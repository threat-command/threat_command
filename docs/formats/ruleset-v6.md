# Ruleset format `gen.rules/6` (two-paths TP3)

`gen.rules/6` follows `gen.rules/5` (`docs/formats/ruleset-v5.md`). Schema source: `packages/packs/src/rules.ts` (`RulesFileV6`, `GameDataHooksV6`), `validateRules.ts` (`RULES_SCHEMA_V6`, `validateRulesFileV6`, `upgradeRulesFileV5`), rendered schema `packages/packs/schemas/rules-v6.schema.json`.

Why: the engine assumed Zero Hour in four places the ruleset can state instead (`docs/plans/two-paths.md` section 6.2, B4 to B7). A game that is not Zero Hour has its own ranks, upgrades and bridge, and its AI plans name its own buttons.

## What changes from 5

- The schema literal is `gen.rules/6`; every kind of v5 keeps its shape, and the objects use the v5 component descriptors.
- `gameData` entries gain a required `hooks` object with seven keys, each a ruleset id or `null`. The sim reads the id and never builds one from a name or a pack prefix; a `null` hook switches its behaviour off.
- `gameData` entries may carry an optional boolean `zeroPowerFullSpeed` (absent: false). EA's energy ratio is the player's production when it draws nothing, so a player with no energy object at all (0 made, 0 drawn) has ratio 0 and builds at `MinLowEnergyProductionSpeed` (half speed). True makes 0 / 0 full power; a real shortage (consumption above production) still slows builds. The 2050 pack sets it (the Fray has no power, and no side should build at half speed before it has a consumer); Zero Hour leaves it off (docs/decisions.md G-S1).
- 2050 additions, both optional so every earlier v6 pack stays valid (`docs/components/power-upkeep.md`): the component type `powerUpkeep` (`{ draw: integer }`, descriptor in `packages/packs/src/simComponents2050.ts`; negative = it supplies power), and on a `factions` entry `brownoutTiers: { fireDeficit, offlineDeficit }` (integers from 1; a deficit is demand minus supply: any deficit is tier 1, `fireDeficit` or more tier 2, `offlineDeficit` or more tier 3). A faction without it keeps the single brown-out.
- 2050 addition (optional, also valid in `gen.rules/5` packs): an object's `prerequisites[]` may hold `{ upgrade: id }`, which holds while the player owns that player upgrade (`docs/components/production-prerequisites.md`). Zero Hour never uses it.
- 2050 generals (optional; valid in `gen.rules/4` to `6` packs; Zero Hour never writes them; `docs/plans/2050-generals.md`): an object's `prerequisites[]` may hold `{ withoutUpgrade: id }` (met while the player does not own that player upgrade, `gen.rules/5` and later); a `factions` entry may carry `generals: [{ id, label, upgrade, purchaseScienceSets: [{ rank, commandSet }] }]`, where a player who owns a general's `upgrade` buys from that general's sets instead of the faction's own (a faction with generals refuses a science on no set of the active ladder); and a purchase set's `rank` may be any of 1 to 5 (Zero Hour keeps 1, 3 and 5).
- 2050 rank tables per faction (optional; valid wherever a `factions` entry has `purchaseScienceSets`; Zero Hour never writes it): a `factions` entry may carry `ranks: [{ level, skillPointsNeeded, sciencesGranted, sciencePurchasePointsGranted }]`, the same rows as `gameData.ranks` and numbered 1, 2, 3 ... in order. A player of that faction ranks up, is capped and starts at a rank by this table; a faction without `ranks` plays `gameData.ranks`. The 2050 rules give Argent five ranks (0 / 120 / 350 / 700 / 1200) and leave Kiln, Fray and the Null Directive the ruleset's three (0 / 300 / 900).
- 2050 player effects (optional; every rules version that has `upgrades` and `sciences`; Zero Hour never writes them; `docs/plans/2050-generals-build.md` section 3 and amendment 1): a `sciences` entry may carry `grantsUpgrades: [id]` and `grantsSciences: [id]` (owning the science grants those player upgrades and sciences once, directly, not through the purchase check; `grantsSciences` names sciences of the same file and not the science itself); a player-type `upgrades` entry may carry `playerEffects: { cost?, buildTime?, factors? }` (`cost` and `buildTime` are lists of `{ kinds?, objects?, percent }` that change what the objects they select cost and take to build, `percent` as authored, 25 = 25 percent more, -25 = a quarter off, above -100, at least one of `kinds` or `objects`; `factors` is a record of named per-player multipliers above 0, read in the sim through `playerFactor`: `air.rearm`, `mesh.reach`, `mesh.bonus` and `mesh.reach.stratos` today; the last is read only by a Mesh aura that opts into it with `reachFactor`, on top of `mesh.reach`). Effects combine by product over the upgrades a player owns.

| Hook | Read by | Zero Hour's id |
|---|---|---|
| `veteranUpgrade`, `eliteUpgrade`, `heroicUpgrade` | a unit's promotion gives it the level's object upgrade (EA `getVetUpgradeName`; the modules triggered by it, such as a tank's auto-heal) | `zh.Upgrade_Veterancy_VETERAN`, `_ELITE`, `_HEROIC` |
| `nationalismUpgrade`, `fanaticismUpgrade` | the horde morale bonuses (`evaluateMoraleBonus`) | `zh.Upgrade_Nationalism`, `zh.Upgrade_Fanaticism` |
| `workerSupplyBoostUpgrade` | a worker's delivery bonus (`getUpgradedSupplyBoost`) | `zh.Upgrade_GLAWorkerShoes` |
| `bridgeTemplate` | the object a map-placed bridge becomes; without one, the first non-landmark bridge object | `zh.GenericBridge` |

- The skirmish AI plans name a command button by its ruleset id (`zh.Command_...`), not by the INI name. The importer resolves each name against the pack's `commands` when it compiles the plan (an exact match; a name the pack has no command for stays as written). The five actions that take a button are `teamUseCommandButtonAbility`, `teamHuntWithCommandButton`, `teamPartialUseCommandButton`, `teamAllUseCommandButtonOnNearestObjectType` and `skirmishWaitForCommandButtonAvailableAll`. The sim looks the id up and adds nothing.
- The sim's default rank table is empty. A ruleset's ranks are its `gameData.ranks`; a world on content with none starts at rank 1 with no purchase point and no science. (This is a change of the sim, not of the file format; it moved the world hash of every scenario that has no rank table of its own, see `docs/decisions.md`, TP3.)

## Migration

`upgradeRulesFileV5` (pure) changes the literal and gives `gameData` empty hooks. `threat-command migrate-rules --to 6 --in <v5 packs> --out <v6 packs>` (`packages/importer/src/rules/migrateV6.ts`) also derives the hooks from the ids the pack defines (`deriveHooks`, `packages/importer/src/rules/hooks.ts`: the one place the slots meet Zero Hour's names) and resolves the AI button names. It needs no install, and its output equals a fresh `threat-command import` byte for byte (`tests/realdata/hooks.real.test.ts`, checked on the real install).

Overlays for `^5` are read forward as `^6` (`READ_FORWARD`); nothing an overlay can name moved.

## Import

`threat-command import` writes `gen.rules/6` by default (`importPacks({ rules: { schema: 5 } })` still writes the earlier version, which the migration tests use). Zero Hour's seven hook ids and the 237 button arguments of its twelve skirmish plans are the only differences from the `gen.rules/5` import.
