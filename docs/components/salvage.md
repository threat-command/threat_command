# Component: `crate.salvage` (`docs/components/salvage.md`)

**Owner:** WP-A · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.5
**Zero Hour module:** SalvageCrateCollide (SalvageCrateCollide.cpp:62-236)

A crate a dying GLA vehicle drops. A `salvager` that collides with it takes ONE reward, tried in EA's order (`executeSalvage`, `src/crates/salvage.ts`):

1. Armour: an `armorSalvager` not yet at `crateUpgradeTwo`. No chance roll. First pickup sets `crateUpgradeOne` (flag and model condition), the second swaps it for `Two`.
2. Weapon: a `weaponSalvager` not yet at `Two`, when the weapon chance passes. Same One then Two.
3. Level: a trainable unit below heroic, when the level chance passes: one level.
4. Money: otherwise, a draw between `MinMoney` and `MaxMoney`, deposited for the collector's player (the money chance is never tested; EA assumes it).

Config: `weaponChanceFraction`, `levelChanceFraction`, `moneyChanceFraction` (INI percent, converted by `convertUnits`), `minMoney`, `maxMoney`. A chance of exactly 1 draws no random number (EA `testWeaponChance`). Draws use the logic stream, so replays hold.

Events: `salvaged` (kind armor / weapon / level / money) then `crateCollected`.

Tests: `tests/crates/salvage.test.ts`; scenario `gla-a-salvage` (synthetic and zh). Mutations: `scripts/gla-a-mutations.mjs` (named per behaviour).
