# Ruleset format `gen.rules/5` (GLA milestone, phase 0)

`gen.rules/5` follows `gen.rules/4` (`docs/formats/ruleset-v4.md`). Schema source: `packages/packs/src/rules.ts` (`RulesFileV5`), `validateRules.ts` (`RULES_SCHEMA_V5`, `validateRulesFileV5`, `upgradeRulesFileV4`), `simComponentsV5.ts` (component descriptors), rendered schema `packages/packs/schemas/rules-v5.schema.json` (`UPDATE_SCHEMAS=1`).

## What changes from 4

- The schema literal is `gen.rules/5`; every kind of v4 keeps its shape.
- `gameData` entries gain a required `maxTunnelCapacity` (integer >= 0; EA `GameData.ini` `MaxTunnelCapacity`, stock 10). A pack without one reads as 10 (`DEFAULT_MAX_TUNNEL_CAPACITY_V5`). It is a live field (`gameData.maxTunnelCapacity`, M7 registry).
- 26 new component types (strict descriptors, suffixes converted by `convertUnits`: Ms -> Ticks, PerSec -> PerTick, Percent -> Fraction): `ai.worker`, `death.rebuildHole`, `rebuildHole`, `upgrade.replaceObject`, `crate.salvage`, `power.cashBounty`, `productionExit.spawnPoint`, `demoTrap`, `grantStealth`, `container.tunnel`, `container.riderChange`, `body.undead`, `slowDeath.battleBus`, `mobMemberSlaved`, `spawnAfterCooldown`, `container.transport` (eight optional keys), `hijacker`, `infiltrate.hijack`, `infiltrate.carBomb`, `infiltrate.powerPlant`, `infiltrate.supplyCenter`, `infiltrate.militaryFactory`, `infiltrate.commandCenter`, `infiltrate.superweapon`, `infiltrate.internetCenter`, `infiltrate.fakeBuilding`. The config of each is in `simComponentsV5.ts`; the behaviour is in `docs/components/` (owner noted on each page).
- Statuses `boobyTrapped`, `captured`, `rider1`..`rider8`; disabled type `sabotaged`.
- Template fields `buildVariations[]` and `reskinnedFrom` (the sim reads both; the ruleset carries no reskin link yet, so `reskinnedFrom` is inert).

## Migration

`upgradeRulesFileV4` (pure) changes the literal and gives `gameData` its capacity. A v4 `objects` file names the GLA module types with an empty config, which is not valid at schema 5; `threat-command migrate-rules --to 5` (`packages/importer/src/rules/migrateV5.ts`) runs the pure steps and the mappers (see "The importer" below).

## Sim gate

`isV5Content` (`packages/sim/src/parts/glaContent.ts`) selects the GLA factories: a v4 pack never registers them, so every recorded hash is unchanged (decision G-D3).

## Fixed AI kinds (fixture AI plan)

`aiBuildTypeNearestTeam` [{player}, objects, {team}]; `setRandomTimer` [counter, min, max]; `setRandomMsecTimer` (ticks); `teamGuardInTunnelNetwork` [{team}]; `teamIncreasePriority` [{team}]; `playerTriggeredSpecialPower` and `playerCompletedSpecialPower` [{player}, power]; `teamEnteredAreaEntirely` [{team}, {area}, surfaces int]; `teamSomeHaveObjectStatus` [{team}, status].

## The importer (WP-D)

`threat-command import` writes `gen.rules/5` by default (`buildRuleset({ schema })` still writes 4 and earlier for the migration tests). Mappers: `packages/importer/src/rules/map/components/gla{A,B,C}.ts`, table `gla.ts` (`COMPONENT_MAPPERS_V5`, exactly `SIM_COMPONENT_TYPES_V5`); a schema-5 build looks a type up there first. Conventions the descriptors leave open:

- **Defaults** are the EA module-data constructors'. A percent is the INI's number (`Bounty 20%` is `20`, `HoleHealthRegen%PerSecond` defaults to 10 because EA's 0.1 is a fraction, the salvage chances to 100 / 25 / 75). A duration key keeps the INI's milliseconds; `MobMemberSlavedUpdate.CatchUpCrisisBailTime` is the one frame count and is written in milliseconds (`floor(frames * 100 / 3)`, 30 frames is 1000).
- **`container.transport`**: the eight keys are written only when they are not `false` / `0`, so an absent key reads as false / 0. `ScatterNearbyOnExit` is `true` in EA (`TransportContainModuleData`), so a transport writes `scatterNearbyOnExit: true` unless the INI says `No`. `container.riderChange` always writes all eight.
- **`container.tunnel`**: the OpenContain keys over the tunnel's constructor (INFANTRY only, no capacity limit: the capacity is `gameData.maxTunnelCapacity`) and `timeForFullHealMs` (default one frame, 33).
- **`container.riderChange`**: `Rider1..8` are `NAME MODELCONDITION WEAPONSET STATUS COMMANDSET LOCOMOTORSET`; `modelCondition` / `weaponSetFlag` / `status` are the engine names (`rider2`, `weaponRider2`, `rider2`). A command set that does not exist (the cinematic bike names five) is no override (`null`), not an unresolved reference. `scuttleStatus` is a model condition (`toppled`).
- **`productionExit.spawnPoint`**: `spawnPoints` are the `SpawnPoint01..` bones (at most 10, stopping at the first gap) of the models the object draws, object-local; without `--data` they are `[]`.
- **`slowDeath.battleBus`**: only the `FINAL` OCL is a field; `FX` lines and the other phases' OCLs stay in `unmapped` (a non-final `OCL` line is reported, stock has none).
- **Natives**: `gameData.maxTunnelCapacity` (before `unmapped`) and the weapon `allowAttackGarrisonedBldgs` (before `unmapped`, written only on the 17 weapons that state it). The latter fixes the M6b seam bug: the sim reads it as `weapon.native.allowAttackGarrisonedBldgs`, which was always undefined.
- **AI**: the nine kinds have rows in `map/skirmishAi/vocabulary.ts` (`CONDITION_ROWS_V5`, `ACTION_ROWS_V5`): the four conditions `playerTriggeredSpecialPower`, `playerCompletedSpecialPower`, `teamEnteredAreaEntirely`, `teamSomeHaveObjectStatus` and the five actions `aiBuildTypeNearestTeam`, `setRandomTimer`, `setRandomMsecTimer` (seconds as ticks with the float32 rule), `teamGuardInTunnelNetwork`, `teamIncreasePriority`. The unsupported ledger of all 12 plans is empty.

`threat-command migrate-rules --to 5 [--data]` runs the same mappers over a v4 pack's `unmapped` lines and equals a fresh import byte for byte with `--data`. A v4 pack dropped the nine AI kinds' actions (and kept a condition's EA name only), so `--data` recompiles `skirmishAi.json` from the install's scripts; without `--data` the spawn points are `[]` and the AI stays v4's (a warning says so). `tests/realdata/gla.real.test.ts` and `oracle/glaOracle.ts` compare the pack to an independent reading of the install.
