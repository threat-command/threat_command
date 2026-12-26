# Component: content compiler and unit conversions (`docs/components/content-units.md`)

**Owner:** WP-A · **Status:** ported · **Phase:** load time (not a component)
**Zero Hour module:** the INI loaders' frame conversions (`INI::parseDurationUnsignedInt`, `parseVelocityReal`, `parseAngularVelocityReal`) · **Plan:** `docs/plans/milestone-4.md` section 5.10, `docs/formats/ruleset.md` "Runtime conversions"

## What it does

`compileContent(ruleset)` turns loaded ruleset entries into the immutable `SimContent` the world runs on: templates (index, kinds,
geometry, layer, components, armour/weapon/locomotor sets, vision, experience), compiled weapons, armours and locomotors by id, the
globals, and a content hash. Everything the sim reads is in sim units: ticks, per tick, per tick squared, radians, multipliers.
The input is structural, so a `gen.rules/0` pack read from `zh-rules/rules/*.json` (`rulesetFromFiles`) and a future `/1` pack both work.

## Conversions (all in `src/content/units.ts`, all with literal-value tests)

| From | To | Rule | Example |
|---|---|---|---|
| integer milliseconds | ticks | `ceil(ms * 3 / 100)` | 2000 ms is 60; 300 ms is 9; 1 ms is 1 |
| real milliseconds | ticks | `ms * fround(0.03)`, no rounding | 2000 is 59.99999866 |
| build seconds | frames | `trunc(fround(fround(sec) * 30))` | 2.1 s is 62 (plain decimal gives 63) |
| per second | per tick | `/ 30` | 120/s is 4; 300/s is 10 |
| per second squared | per tick squared | `/ 900` | 60 is 1/15; gravity -64 is -0.0711 |
| degrees per second | radians per tick | `deg * pi / 180 / 30` | 180 is pi/30 = 0.10471975511965977 |
| percent | multiplier | `/ 100` | 125 is 1.25 |

**Config fields** (component `config` objects, weapon and locomotor extras beyond the known fields) convert by name suffix, and the key is
renamed to its sim unit: `*Ms` -> `*Ticks`, `*MsReal` -> `*Ticks` (no rounding), `*DegPerSec` -> `*RadPerTick`, `*Deg` -> `*Rad`, `*PerSec2` -> `*PerTick2`,
`*PerSec` -> `*PerTick`, `*Percent` -> `*Fraction`. Number arrays under such a suffix convert element-wise. Other fields pass through; nested objects and arrays recurse.
A v0 pack's placeholder configs (`{}`) are tolerated: every consumer treats a missing field as its default.

## Compiled shapes

- `TemplateDef`: `id`, `index` (position in the id-sorted list, fits u16), `kinds`, `geometry`, `layer` (`air` iff kind `aircraft`), `components` (type, key, converted config), `armorSets`, `weaponSets`, `locomotorSets`, `visionRange`, `experience`.
- `WeaponDef`: damage fields as in the ruleset; `delayMinTicks`/`delayMaxTicks`, `clipReloadTicks`, `preAttackDelayTicks` in ticks; `projectileSpeed` per tick (999999/s = 33333.3 per tick = instant); `bonuses[].multiplier`; `native` = converted unknown fields (scatter, pitch limits ...).
- `ArmorDef.multiplier[damageType]`; `LocomotorDef` speeds per tick, accelerations per tick squared, `turnRate` radians per tick, `preferredHeight`, `appearance`, `zAxis`, `native`. Missing `*Damaged` values take the undamaged ones; `braking` defaults to 99999/s^2 as in the ruleset.
- `GameData` from the `gameData` entry (`compileGameData`), whose shape is the importer's `gen.rules/1` entry (`GameDataEntryV0`), in INI units: `gravity`, `unitDamagedThreshold`, `unitReallyDamagedThreshold`, `partitionCellSize`, `healthBonusPercent {regular, veteran, elite, heroic}` (percent), `weaponBonuses[] {condition, field, percent}` (the whole global table: veteran, elite, hero, garrisoned, horde, battle plans ...; `veterancyWeaponBonus` is its veteran/elite/hero rows) and the nested `ai` block (`guardChaseUnitsDurationMs`, `guardEnemyScanRateMs`, `guardEnemyReturnScanRateMs`, `guardInner/OuterModifierAi/Human`, `forceIdleMs`, `infantryPathfindDiameter`, `vehiclePathfindDiameter`). Each field is optional; an absent entry or field takes the stock value from `DEFAULT_GAME_DATA`. The mood-check rate is not a game-data field: it is `moodCheckRateMs` in each `ai.basic` component config (converted to `moodCheckRateTicks`); `GameData.moodAttackCheckRateTicks` is only the fallback for a config without one.

## One place converts

`compileContent` is the only place units are converted. Weapons and armours reach combat as `SimContent.weapons` / `.armors` (`combatDataFromContent`), templates as `TemplateDef.weaponSets` / `armorSets` / `experience`, and component configs arrive already renamed: combat reads `destructionDelayTicks`, `turnRateRadPerTick`, `naturalYawRad`, `recenterTicks`, `minLifetimeTicks`, `initialDelayTicks`, `maxLifespanTicks`, `flightPathAdjustDistPerTick`, `sinkRatePerTick`, `modifierBonusPerOverkillFraction`, `fuelLifetimeTicks`, `initialVelocityPerTick` ... and never multiplies by 30 or divides by 100 itself. `scenario/assembly.ts` (`realParts`, `withEngineComponents`) adds the object-level components (`weapons`, `experience`, `turrets`, plus `physics` and `locomotion` for units with a locomotor set) to the compiled templates.

## Content hash

FNV-1a 32 of the canonical JSON of the input (keys sorted at every depth, `undefined` dropped), 8 hex digits. It goes into every scenario result so a changed import explains a changed outcome.

## Errors

Duplicate object ids and more than 65,535 templates throw. Unknown component types are not an error here; the world reports them once per type as `unportedComponent`.

## Vectors

`tests/content/units.test.ts` (literal values per conversion) and `tests/content/compile.test.ts` (hand-computed Overlord gun, Comanche locomotor, id ordering, hash behaviour, and, when a pack is present, the verified Crusader/Overlord/Comanche facts from plan 3.8).

| Vector | Pins | Fails when |
|---|---|---|
| 2000 ms is 60, 2.1 s is 62 frames, 180 deg/s is pi/30 | each conversion | a rounding rule or divisor changes |
| Overlord gun: 9, 60, 3, speed 10, bonus 1.25 | weapon compilation | a field is not converted or converted twice |
| Comanche locomotor: speed 4, accel 1/15 | locomotor compilation | per-second vs per-tick mix-up |
| reversed key order gives the same hash | content hash is canonical | the hash depends on key order |

## Not covered

Validation of component configs against `simComponents.ts` (WP-D's v1 validators); OCL and FX references (M5).

## Milestone 5 fields (phase 0)

`compileContent` also reads, from `gen.rules/1` (defaults) and `gen.rules/2` entries: per template `cost {money, buildTimeSec, refund}`, `buildable`, `prerequisites`, `commandSet`, `energy {production, bonus}`,
`transportSlots`, `buildCompletion`, `isPrerequisite`, `isForbidden`, `isBridge`, `maxSimultaneousOfType`, `maxSimultaneousLinkKey`, `factoryExitWidth`, `factoryExtraBibWidth`, `skillPointValue`, `fence`, `enterGuard`, `hijackGuard`
and `dock` (a copy of the first `dock.*` component's bone geometry); the maps `upgrades`, `sciences`, `commandSets`, `commands`, `crates`, `ocls` (object creation lists with `steps`, durations in ticks, percents as fractions, degrees as radians) and `factions`;
and the `GameData` economy keys (`valuePerSupplyBox`, `buildSpeed`, `minDistFromEdgeOfMapForBuild`, `supplyBuildBorder`, `allowedHeightVariationForBuilding`, the three low-energy keys, `multipleFactory`, `refundPercent`, `sellPercentage`,
`baseRegenFractionPerSecond` from the INI percent, `baseRegenDelayTicks`, `defaultStartingCash`, `ranks`). Build times stay in seconds on the template: the float32 frame arithmetic is `Economy.calcTimeToBuild`'s.
A v1 object gets the template constructor's defaults for the v2 natives (`buildCompletion: placedByPlayer`, zeros, nulls), so the M4 rulesets and scenarios run unchanged. Tests: `tests/content/economy.test.ts`.
