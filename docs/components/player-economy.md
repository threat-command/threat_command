# Service: the player economy (`docs/components/player-economy.md`)

**Owner:** WP-A (phase 0 wrote it, minimal and exact; WP-A extends it behind `Economy`) · **Status:** partial (see Not covered) · **Phase:** service (`player/economy.ts`)
**Zero Hour source:** `Money.cpp`, `Energy.cpp:55-300`, `Player.cpp` (`addRadar`, `onPowerBrownOutChange`, `addSkillPoints`, `setRankLevel`), `ThingTemplate.cpp:1532-1598` (`calcCostToBuild`, `calcTimeToBuild`), `Upgrade.cpp:157` · **Plan:** `docs/plans/milestone-5.md` 3.1, 3.2, 5.2, 6.1

## What it does

Money (an integer), energy accounting from completed objects, brown-out, radar, player upgrades, sciences, rank and skill points, and the two EA build formulas. All of it lives in `PlayerState`
(hashed); the service is `world.services.economy`.

## Rules

- **R1 (money).** `withdraw` returns false and changes nothing when the player has less; deposit and withdraw emit `moneyChanged {delta, balance, reason}`.
- **R2 (ratio).** `supplyRatio` = production / consumption as float32; with no consumption it is the production itself, so 0 / 0 is 0.
- **R3 (counting).** An object adds its template `energy.production` (positive: production, negative: consumption) when it joins a player finished (`World.create` without `underConstruction`, or
  `completeConstruction`) and removes it when destroyed (`World.destroy`). A disabled producer is not counted (`docs/components/disabled.md` R5). Control rods and overcharge add `energy.bonus` through `addPowerBonus`.
- **R4 (brown-out).** Every energy change re-evaluates `production < consumption`. The radar is disabled while browned out (a 2050 faction with `brownoutTiers`: only at tier 3, `docs/components/power-upkeep.md`); on the edge every `powered` object of the player is disabled
  `underpowered` (or enabled); a `powered` object that joins during a brown-out is disabled at once. Each change emits `powerChanged`; `radarChanged` when `hasRadar` flips.
- **R5 (radar).** `hasRadar` = (not disabled, or a disable-proof radar is owned) and the radar count is above 0.
- **R6 (build time).** `calcTimeToBuild(unit)` = `buildFrames(seconds, ratio)`: `t = trunc(f32(f32(seconds) * 30))`, scaled by `buildSpeed`, then `ratio = min(ratio, 1)`, `rate = f32(1 - f32(f32(1 - ratio) * penalty))`,
  `rate = max(rate, min speed)`, `if ratio < 1: rate = min(rate, max speed)`, `rate = 0.01 if rate <= 0`, `t = trunc(f32(t / rate))`, every step float32 (decision M5-D5). An upgrade's time is `trunc(f32(f32(seconds) * 30))`, with
  no power penalty (`Upgrade.cpp:167`). The factory-count multiplier (`multipleFactory`) is WP-A's.
- **R7 (rank).** `addSkillPoints(n)` adds `ceil(n * modifier)` capped at the last rank's threshold; each threshold reached sets the rank, adds the rank's purchase points and sciences, emits `rankChanged` and `scienceGranted`.
  A player starts with the purchase points and sciences of ranks 1 up to its starting rank.
- **R7b (kill points).** `addSkillPointsForKill(killer, victim)` is called from combat's `scoreTheKill` (`rank.md`).
- **R8 (player upgrades).** `addPlayerUpgrade` records it (clearing its in-production mark) and updates the upgrade modules of every object the player owns.

## Vectors

`tests/player/economy.test.ts`. Build time: 10 s is 300 frames with power, 600 with a 0 / 0 ratio (decision S1: ported as written), 375 at 5 / 6 and 420 at 5 / 7, where float64 arithmetic gives 374 and 419; a 5 s dozer is 150; 2.1 s is 62.
Mutations 4 and 5 of the plan (float64 instead of float32; 0 / 0 treated as full power) fail these.

- **R9 (contributions).** A component that adds to the economy beyond the template's `energy` (control rods and overcharge bonus, a radar upgrade) implements `releaseEconomy()`; `objectEnergy(obj, false)` (the world's `destroy`) calls it on every component, so nothing leaks when a building is killed, destroyed or sold.

## Vectors (WP-A)

`tests/player/buildTime.test.ts`: nine hand/float32-emulated vectors (10 s: 300 at full power, 600 at 0 / 0, 375 at 5 / 6, 420 at 5 / 7; 5 s: 210 at 5 / 7; 1,200 for 20 s at 0; 900), the build-speed slot, the penalty bounds, a live player at 5 / 7, upgrades unpenalised, and the MultipleFactory sequence 300, 240, 192, 153, 122.
`tests/player/rank.test.ts` (rank). The expected values come from a float32 emulation written outside the repository (struct pack per operation).

## Not covered

Production cost and time change maps, handicaps, sabotage, sale-time power removal (the build assistant's).
