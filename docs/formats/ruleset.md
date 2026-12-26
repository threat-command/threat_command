# Ruleset (`gen.rules/1` and `gen.rules/2`; `/3` and `/4` below)

The ruleset is the engine-facing rules of a game, one file per kind of entry. Every value the engine runs is a **native field**; every other line of the source data is kept verbatim in `unmapped` until the engine ports the thing it configures. Presentation never enters the ruleset: it goes to `zh-skin/unmapped.json`. A ruleset carries engine names only (`armorPiercing`, `crateUpgradeOne`), never a Zero Hour constant, INI key or module name, except inside `unmapped`, in ids (`zh.<name>`) and in opaque component keys.

Version 1 (Milestone 4) types every component the simulation runs, adds the new weapon and locomotor fields and the twelfth file `gameData.json`; see "Version 1" below. A `gen.rules/0` pack converts with `threat-command migrate-rules`. Version 2 (Milestone 5) adds object natives, the economy and ranks of `gameData`, the `crates` kind, creation list steps and 43 more component types; see "`gen.rules/2`" at the end. A `gen.rules/1` pack converts with `threat-command migrate-rules --to 2`.

Types: `packages/packs/src/rules.ts` and, for component configs, `packages/packs/src/simComponents.ts`. Validators: `validateRulesFile`, `validateSkinUnmapped`, `validateProvenance`, `validateRulesReport` in `@threat-command/packs`. Schemas: `packages/packs/schemas/{rules,rules-v2,skin-unmapped,provenance,rules-report}.schema.json`, rendered from the validator's `SHAPES` and `FIELDS` tables, and `sim-components.schema.json`, rendered from the component descriptors in `simComponents.ts`; `tests/schemaSync.test.ts` checks every file against its source (`UPDATE_SCHEMAS=1` rewrites them). Pack layout: [pack.md](pack.md).

## Files

```
packs/zh-rules/rules/objects.json  weapons.json  armors.json  locomotors.json  upgrades.json  sciences.json
                      specialPowers.json  commandSets.json  commands.json  objectCreationLists.json  factions.json  gameData.json
                      crates.json   (gen.rules/2 only)
packs/zh-rules/provenance.json
packs/zh-skin/unmapped.json
packs/rules-report.json
```

- **`rules/<kind>.json`**: `{ "schema": "gen.rules/1", "kind": "<kind>", "entries": [...] }`. Entries are sorted by `id` (UTF-16 code unit order) and ids are unique within the file. Every entry has all of its kind's keys; unknown keys are errors.
- **`provenance.json`** (`gen.provenance/0`): per entry its source file, line span, what it was copied from (`DefaultThingTemplate`, a reskin parent, `DefaultUpgrade`, `builtin`), later redefinition sites, and per component its tag, line and source module type. The engine never reads it. Entries sorted by kind (the order of the list above), then id. `line` and `endLine` are at least 1, except `0, 0` on an entry whose `copiedFrom` is `builtin` (the three veterancy upgrades are created in code and have no source line); the validator rejects 0 on any other entry.
- **`zh-skin/unmapped.json`** (`gen.skin-unmapped/0`): `{ kind, id, entries }` per ruleset entry that has presentation leftovers (sounds, art, FX, draw modules), same sort.
- **`rules-report.json`** (`gen.rules-report/0`): `generator`, `totals` (entries per kind, property counts by disposition, `propertiesUnaccounted`, `refsUnresolved`, `moduleTypesWithoutRow`, `unknownKeys`), `byStore` counts, `unaccounted` source lines (`file`, `line`, `key`), `unresolvedRefs` (`kind`, `id`, `field`, `target`) and `diagnostics`. Written beside `import-report.json`.

All files go through `stableJson` ([pack.md](pack.md)); components keep module order, sets keep source order, `damagePercent` keys are sorted.

## Entry shapes

Every native field is always present. A field absent in the source holds the value the game has after load: the constructor default, the default-template copy, the `validate()` fix-up or the resolved sentinel (see "Defaults"). References are strings (see "Ids and references"), `null` for none.

| Kind | Fields |
|---|---|
| `objects` | `id`, `label`, `faction`, `general`, `category`, `kinds[]`, `cost {money, buildTimeSec, refund}`, `buildable` (`yes`, `ignorePrerequisites`, `no`, `aiOnly`), `prerequisites[]` (`{anyOfObjects: id[]}`, `{science: id}` or, from `gen.rules/5`, optional and never in Zero Hour, `{upgrade: id}`: the player owns that player upgrade, `docs/components/production-prerequisites.md`; all must hold, an `anyOfObjects` needs one of its objects), `buildVariations[]`, `commandSet`, `vision {range, shroudClearRange, revealToAllRange}`, `energy {production, bonus}`, `transportSlots`, `crush {crusherLevel, crushableLevel}`, `experience {value[4], required[4], trainable}`, `geometry {shape, majorRadius, minorRadius, height, small}`, `armorSets[]`, `weaponSets[]`, `locomotorSets[]`, `components[]`, `unmapped` |
| `weapons` | `id`, `damage {primary, primaryRadius, secondary, secondaryRadius, type, deathType}`, `range`, `minRange`, `projectile`, `projectileSpeed`, `delayBetweenShotsMs {min, max}`, `clipSize`, `clipReloadMs`, `autoReload` (`yes`, `no`, `returnToBase`), `preAttackDelayMs`, `preAttackType` (`perShot`, `perAttack`, `perClip`), `radiusDamageAffects[]`, `targets[]`, `bonuses[] {condition, field, percent}`, `unmapped` |
| `armors` | `id`, `damagePercent {<damage type>: percent}` for every damage type, keys sorted |
| `locomotors` | `id`, `surfaces[]`, `speed`, `speedDamaged`, `minSpeed`, `minTurnSpeed`, `acceleration`, `accelerationDamaged`, `braking`, `lift`, `liftDamaged`, `turnRateDegPerSec`, `turnRateDamagedDegPerSec`, `preferredHeight`, `appearance`, `zAxis`, `unmapped` |
| `upgrades` | `id`, `label`, `type` (`player`, `object`), `cost {money, buildTimeSec}`, `builtin`, `unmapped` |
| `sciences` | `id`, `label`, `prerequisites[]`, `purchaseCost` (0 = cannot be purchased), `grantable`, `unmapped` |
| `specialPowers` | `id`, `power`, `reloadMs`, `requiredScience`, `publicTimer`, `sharedSyncedTimer`, `unmapped` |
| `commandSets` | `id`, `slots[] {slot, command}` (`slot` is the 1-based button position, strictly ascending), `unmapped` |
| `commands` | `id`, `action`, `object`, `upgrade`, `specialPower`, `sciences[]`, `weaponSlot` (`primary`, `secondary`, `tertiary` or `null`), `options[]`, `unmapped` |
| `objectCreationLists` | `id`, `unmapped` (the creation steps stay verbatim until the engine ports them) |
| `factions` | `id`, `label`, `side`, `baseSide`, `playable`, `startMoney`, `startingBuilding`, `startingUnits[]`, `intrinsicSciences[]`, `unmapped` |
| `gameData` | one entry, `zh.GameData` (v1): see "Version 1" |

Nested shapes:

- **Armour set** `{key, conditions[], armor}` and **weapon set** `{key, conditions[], weapons[] {slot, ref}, shareReloadTime, lockSharedAcrossSets, unmapped}`. `conditions` are engine names sorted ascending and unique; `key` is the conditions joined by `+` (`""` for none), unique within the object. It is the stable address an overlay uses to replace one set. A weapon set holds at most one weapon per slot, slots in `primary`, `secondary`, `tertiary` order.
- **Locomotor set** `{set, refs[]}` with `set` in `normal`, `normalUpgraded`, `freefall`, `wander`, `panic`, `taxiing`, `supersonic`, `sluggish`; one entry per set, in that order.
- **Component** `{key, type, config, unmapped}`: one per behaviour or body module of the object, in module order. `key` is the module tag, opaque and unique within the entry. `type` is the engine component type from the module map (`body.active`, `slowDeath.jet`, `lifetime`; `unknown` for a module with no map row). `config` is the component's native data: in v1 every type of the Milestone 4 set has a full typed config (the table under "Version 1"); every other type has `{}`. `unmapped` holds at most one block, the module verbatim minus what is already in `config`. Draw and client-update modules and presentation behaviours are not components; they are in the skin file.

Enum and flag values come from explicit name tables in the importer (`packages/importer/src/rules/map/names.ts`), copied from the original game's own name lists, never from a case rule. `kinds`, `damage.type`, `deathType`, `radiusDamageAffects`, `targets`, `bonuses`, `surfaces`, `appearance`, `zAxis`, `power`, `action` and `options` are lower camel case names from those tables and are stable identifiers an overlay may match on. Lists that come from a flag set are written in the table's order.

## Units

A native number is the source token read the way the original parser reads it. **No conversion is applied at import**: `===` between a native value and the source reading is the fidelity test. The unit is in the field name or in this table.

| Fields | Unit |
|---|---|
| `cost.money`, `cost.refund`, `purchaseCost`, `startMoney` | whole currency units, integer (the source parser reads `%d`: `250.0` is 250) |
| `*Sec` (`buildTimeSec`) | seconds, real |
| `*Ms` (`delayBetweenShotsMs`, `clipReloadMs`, `preAttackDelayMs`, `reloadMs`) | milliseconds, integer |
| `range`, `minRange`, `vision.*`, `damage.*Radius`, `geometry.*`, `preferredHeight` | world distance units, real |
| `projectileSpeed`, `speed*`, `minSpeed`, `minTurnSpeed` | distance per second |
| `acceleration*`, `braking`, `lift*` | distance per second squared |
| `turnRate*DegPerSec` | degrees per second |
| `damagePercent` values, `bonuses[].percent` | percent: 100 leaves damage unchanged (the number before the `%` in the source) |
| `experience.*` | experience points, integer |

`revealToAllRange` is `-1` when the object has none. A weapon with no projectile fires at `projectileSpeed` 999999 (effectively instant), as in the source.

## Runtime conversions (informative, for the simulation)

The source stores 32-bit floats and converts to per-frame units at load; frame-exact behaviour needs the same arithmetic. The game runs 30 logic frames per second. The simulation applies:

- Integer millisecond durations to frames: `ceil(ms * 3 / 100)`. This equals the original's `ceilf(ms * 0.03f)` for every ms from 0 to 600,000 (checked exhaustively). Real durations: `ms * fround(0.03)`, no rounding.
- Build time to frames: `trunc(fround(fround(sec) * 30))`. Plain decimal arithmetic is wrong for some values (2.1 s is 62 frames in the original, 63 in exact decimal; 139 of the 6,001 values 0.0 to 600.0 in steps of 0.1 differ).
- Distance per second to per frame: divide by 30. Per second squared: divide by 900. Degrees per second to radians per frame: `* pi / 180 / 30`. Percent to multiplier: divide by 100.

## Ids and references

- An id is `zh.` plus the name as the source defines it, case kept. Ids are unique **within a kind**. Four names are defined by more than one kind in stock data (three objects that are also command sets, one that is also a weapon); that is legal, because every reference field has one kind.
- A reference field holds an id of its field's kind, or `null`. The importer resolves references case-sensitively, as the game does. A reference that matches only ignoring case is written with the defined spelling and warned; one that matches nothing is kept as `zh.<token>`, warned and listed in the report's `unresolvedRefs` (`refsUnresolved` must be 0 for a stock import).
- Three veterancy upgrades the game creates in code are ordinary entries with `builtin: true` (`type` `object`, cost 0, time 0), so references to them resolve.
- Default templates (`DefaultThingTemplate`, `DefaultUpgrade`, `DefaultSpecialPower`) are not entries; their values are already in every entry that copies them.

## Defaults

Absent source field, native value: costs `0`, `buildTimeSec` `1` (upgrades `0`), `buildable` `yes`, vision `0`, `shroudClearRange` the vision range when the source has none or a negative value, `revealToAllRange` `-1`, `crushableLevel` `255`, experience all `0` and `trainable` false, geometry sphere with radii and height `1` and `small` false, `projectileSpeed` `999999`, weapon `damage.type` `explosion` and `deathType` `normal`, `autoReload` `yes`, `preAttackType` `perShot`, `radiusDamageAffects` `allies enemies neutrals`, `targets` `ground`, armour `damagePercent` 100 for every type (a `DEFAULT` line sets all types at that point, so a specific line before it is overwritten and one after it wins), science `grantable` true, upgrade `type` `player`, command `action` `none`, special power `power` `invalid`.

Locomotors follow the original's validation: a missing or negative `*Damaged` value takes the undamaged one; `braking` and `minTurnSpeed` default to `99999`; `appearance` `other`; `zAxis` `noZMotiveForce`; for `wings` a `minSpeed` or `minTurnSpeed` of 0 or less becomes `0.01`; for `thrust` a `speed`, `speedDamaged` or `minSpeed` of 0 or less becomes `0.01`.

## `unmapped` encoding

`unmapped` is a list of entries in source order, effective occurrences only (a line the game overrides is not listed; the report counts it as superseded). An entry is a string or a block:

- A **line** is the source tokens joined by single spaces: `"MaxHealth 480.0"`, `"DisplayColor R:100 G:100 B:100"`. Tokens never contain whitespace, control bytes or `=` (the source parser splits on them), so this is lossless at token level. A key with no value is the key alone.
- A **block** is `{ "block": "<header tokens>", "entries": [...] }`, for example `{ "block": "Behavior SlowDeathBehavior ModuleTag_04", "entries": ["SinkRate 2.0", ...] }`; entries nest to any depth.

The validators check this encoding. A later milestone re-reads these lines with the game's own semantics when it ports the thing they configure.

## Domain split

Each source store has a table of every key and block type its parser accepts (`map/domains.ts`), each marked `native` (the mapper reads it into a native field), `rules` (verbatim in the entry's `unmapped`) or `skin` (verbatim in `zh-skin/unmapped.json`). A key the table does not list is `rules` and counts as `unknownKeys` in the report. Presentation is skin: sounds, voices, cameos, shadows, scale, portraits and button art; armour-set `DamageFX` (kept with the set's `Conditions` line so it can be matched back); weapon FX, sounds and recoil; command labels, cursors and images; draw and client-update modules and the presentation behaviours (module map `domain: skin`).

Every source property line ends in exactly one of: a native field, `unmapped`, the skin file, or "superseded" (the game overrides it). `propertiesUnaccounted` in the report must be 0.

## Version 1 (`gen.rules/1`, Milestone 4)

The simulation may read only native fields, so every key it needs from the Milestone 4 component set, and the globals, moved out of `unmapped`. Nothing was lost: the importer's mappers run over the same source lines, and `threat-command migrate-rules` runs them over a v0 pack's `unmapped` blocks. v0 → v1 changes: schema string; new file `gameData.json`; typed `config` for 19 component types; new weapon and locomotor fields; `statuses` in the module map; nothing else moved.

### Component configs

Field names carry the INI's unit (`Ms`, `PerSec`, `Deg`, `Percent`); the sim's content compiler converts. Every field is always present, with the module-data constructor's value when the INI is silent. FX lists are not a ruleset kind, so an FX name is `zh.<name>` and is not checked; an object creation list or weapon name is checked, and a dead name (the game tolerates one) is dropped with a `dead-ref` warning rather than recorded as an unresolved reference. `config` is validated exactly (all fields, right types, no extras) by `validateComponentConfig` and `sim-components.schema.json`.

| Component | Config |
|---|---|
| `body.*` (all five, and the other body types) | `maxHealth`, `initialHealth`, `subdualDamageCap`, `subdualHealRateMs`, `subdualHealAmount` |
| `physics` | `mass`, `shockResistance`, `shockMaxYaw/Pitch/Roll`, `forwardFrictionPerSec`, `lateralFrictionPerSec`, `zFrictionPerSec`, `aerodynamicFrictionPerSec` (defaults 4.5, 4.5, 24, 0), `centerOfMassOffset`, `allowBouncing`, `allowCollideForce`, `killWhenRestingOnGround`, `minFallHeightForDamage`, `fallHeightDamageFactor`, `pitchRollYawFactor`, `vehicleCrashesIntoBuildingWeapon`, `vehicleCrashesIntoNonBuildingWeapon` (weapon ids or null) |
| die filter (in `death.*` and `slowDeath.*`) | `deathTypes[]` (`ALL` expanded to the 21 engine names; a line starts from ALL and applies `ALL`, `NONE`, `+X`, `-X` in order), `veterancyLevels[]`, `exemptStatus[]`, `requiredStatus[]` (engine status names) |
| `death.destroy` | the die filter |
| `death.instant` | the die filter, `fx[]`, `ocl[]`, `weapons[]` |
| `slowDeath.basic` | the die filter, `sinkRatePerSec`, `probabilityModifier`, `modifierBonusPerOverkillPercent`, `sinkDelayMs`, `sinkDelayVarianceMs`, `destructionDelayMs`, `destructionDelayVarianceMs`, `destructionAltitude`, `flingForce`, `flingForceVariance`, `flingPitchDeg`, `flingPitchVarianceDeg`, `phases {initial, midpoint, final}` each `{fx[], ocl[], weapons[]}` |
| `slowDeath.helicopter` | `slowDeath.basic` plus spiral, self-spin, blade fly-off, particle, effect and rubble fields (`spiralOrbitTurnRateDegPerSec`, `fallHowFastPercent`, `delayFromGroundToFinalDeathMs`, `finalRubbleObject`, `maxBrakingPerSec2` ...) |
| `slowDeath.jet` | `slowDeath.basic` plus `fx*`/`ocl*` for ground death, initial, secondary, hit-ground and final blow-up, `delaySecondaryFromInitialDeathMs`, `delayFinalBlowUpFromHitGroundMs`, `rollRate`, `rollRateDeltaPercent`, `pitchRate`, `fallHowFastPercent` |
| `lifetime`, `deletion` | `minLifetimeMs`, `maxLifetimeMs` |
| `heightDie` | `targetHeight`, `targetHeightIncludesStructures`, `onlyWhenMovingDown`, `destroyAttachedParticlesAtHeight`, `snapToGroundOnDeath`, `initialDelayMs` |
| `dumbProjectile` | `maxLifespanMs`, `tumbleRandomly`, `detonateCallsKill`, `orientToFlightPath`, `firstHeight`, `secondHeight`, `firstPercentIndent`, `secondPercentIndent` (percent), `garrisonHitKill {count, fx, requiredKindOf[], forbiddenKindOf[]}`, `flightPathAdjustDistPerSec` |
| `ai.basic`, `ai.transport` | `autoAcquire {whenIdle, stealthed, notWhileAttacking, attackBuildings}`, `moodCheckRateMs` (default 2000), `forbidPlayerCommands`, `turretsLinked`, `turrets[]` |
| turret `{slot, ...}` | `slot` (`main` from `Turret`, `alt` from `AltTurret`), `turnRateDegPerSec`, `pitchRateDegPerSec` (default 0.01 rad/frame = 17.19), `naturalYawDeg`, `naturalPitchDeg`, `firePitchDeg`, `minPhysicalPitchDeg`, `groundUnitPitchDeg`, `controlledSlots[]`, `fireAngleSweepDeg {primary, secondary, tertiary}`, `sweepSpeedModifier {…}`, `allowsPitch`, `recenterMs` (2000), `idleScan {minAngleDeg, maxAngleDeg, minIntervalMs, maxIntervalMs}`, `initiallyDisabled`, `firesWhileTurning` |
| `ai.missile` | the `ai.basic` fields plus `tryToFollowTarget`, `fuelLifetimeMs`, `ignitionDelayMs`, `initialVelocityPerSec`, `distanceToTravelBeforeTurning`, `distanceToTargetBeforeDiving`, `distanceToTargetForLock` (75), `ignitionFx`, `useWeaponSpeed`, `detonateOnNoFuel`, `distanceScatterWhenJammed` (75), `garrisonHitKill`, `detonateCallsKill`, `killSelfDelayMs` (100) |
| `ai.jet` | the `ai.basic` fields plus `needsRunway`, `minHeight`, `keepsParkingSpaceWhenAirborne`, `parkingOffset`, `sneakyOffsetWhenAttacking`, `takeoffPauseMs`, `takeoffDistForMaxLiftPercent`, `outOfAmmoDamagePerSecondPercent`, `attackLocomotorType`, `attackLocomotorPersistMs`, `attackersMissPersistMs`, `returnForAmmoLocomotorType`, `returnToBaseIdleMs` |

### New weapon fields

`scatter {radius, vsInfantry, targetScalar, targets[] {x, y}}`, `targetPitch {minDeg, maxDeg}` (-180 .. 180), `projectileCollidesWith[]` (default `structures`), `shotsPerBarrel` (1), `autoReloadWhenIdleMs`, `acceptableAimDeltaDeg`, `damageDealtAtSelfPosition`, `radiusDamageAngleDeg` (180), `leechRange`, `continuousFire {oneShots, twoShots, coastMs}` (shots needed, 2147483647 for never), `minProjectileSpeed`, `scaleProjectileSpeed`, `shockWave {amount, radius, taperOff}`, `requestAssistRange`.

### New locomotor fields

`preferredHeightDamping`, `circlingRadius`, `extra2DFrictionPerSec`, `speedLimitZ`, `maxThrustAngleDeg`, `groupMovementPriority` (`back`, `middle`, `front`), `allowAirborneMotiveForce`, `apply2DFrictionWhenAirborne`, `airborneTargetingHeight` (2147483647 for none), `worksWhenDead`, `stickToGround`, `canMoveBackwards`, `downhillOnly`, `turnPivotOffset`, `closeEnoughDist`, `closeEnoughDist3D`, `slideIntoPlaceTimeMs`, `wanderWidthFactor`, `wanderLengthFactor`, `wanderAboutPointRadius`, `rudderCorrectionDeg`, `rudderCorrectionRate`, `elevatorCorrectionDeg`, `elevatorCorrectionRate`, and a `presentation` object with the tilt, bounce and suspension factors (rules data the client reads; decision D10).

### `gameData.json`

One entry, `zh.GameData`, folded from `Default/GameData.ini` and `GameData.ini` (fields: later wins, `WeaponBonus` keyed by condition and field) and from the `AIData` blocks of `Default/AIData.ini` and `AIData.ini` (kept as nested blocks; the last block with a key wins it). INI units: `gravity` (distance/s², negative), `unitDamagedThreshold`, `unitReallyDamagedThreshold`, `partitionCellSize`, `movementPenaltyDamageState`, `baseRegenHealthPercentPerSecond`, `baseRegenDelayMs`, `defaultStartingCash`, `defaultStructureRubbleHeight`, `healthBonusPercent {regular, veteran, elite, heroic}`, `weaponBonuses[] {condition, field, percent}` (the global table) and `ai {guardInnerModifierAi, guardOuterModifierAi, guardInnerModifierHuman, guardOuterModifierHuman, guardChaseUnitsDurationMs, guardEnemyScanRateMs, guardEnemyReturnScanRateMs, alertRangeModifier, aggressiveRangeModifier, attackPriorityDistanceModifier, forceIdleMs, attackUsesLineOfSight, attackIgnoreInsignificantBuildings, enableRepulsors, repulsedDistance, wallHeight, maxRetaliationDistance, retaliationFriendsRadius, infantryPathfindDiameter, vehiclePathfindDiameter, minInfantryForGroup, minVehiclesForGroup, minDistanceForGroup, distanceRequiresGroup}`. The side build lists, skill sets and every presentation key of the two stores stay in `unmapped`.

### Module map status

`MODULE_MAP` rows now say what exists: `ported` (mapper and sim: the five `body.*` of the set, `death.destroy`, `death.instant`, `lifetime`, `deletion`, `heightDie`, `dumbProjectile`), `partial` (mapper and a first sim version: `physics`, `slowDeath.*`, `ai.basic`, `ai.transport`, `ai.missile`, `ai.jet`, and the unrelated `body.hive` and `body.undead`) and `unported`. A type has a component mapper exactly when its status is not `unported`.

### Commands

```
threat-command import --data <zhDir> --out <dir> --only rules      # the ruleset alone, about a second
threat-command migrate-rules --in <v0 packs> --out <v1 packs> [--data <zhDir>]
```

`migrate-rules` writes `rules/*.json`, `provenance.json` and `zh-skin/unmapped.json` (other pack files are untouched and unchanged by the bump). The result is byte-identical to a fresh v1 import of the same install, except that a v0 pack never held GameData or AIData: `--data` imports `gameData.json` and its provenance entry from the install, and without it `gameData.json` is written empty.

### Schema policy

One schema bump per milestone that ports components (`/2` in M5, `/3` in M6), each with the same mechanical converter. Unported types keep `config: {}`. An overlay written against `^1` keeps working while a field it touches does not move.

**Overlays (Milestone 7).** A tuning overlay (`docs/formats/overlay.md`) names engine paths of this schema and declares the schema range it was written for (`targets.schema`). Every `gen.rules/N` bump must fill `MOVED_PATHS` of `migrateOverlay` (`packages/packs/src/migrateOverlay.ts`) with every path it moves or renames, so a saved overlay migrates instead of silently missing; a bump that moves no touched path only widens `targets`. The overlay path tables `OVERLAY_ARRAY_KEYS` and `OVERLAY_REF_FIELDS` (`overlayPath.ts`) are part of the bump checklist: a new keyed array that tuning should reach is a new row.

## `gen.rules/2` (Milestone 5)

**Owner:** WP-C. Plan: `docs/plans/milestone-5.md` section 7; decisions M5-D2 (dock and exit bones), M5-D3 (debris to the skin), M5-D4 (`crates` kind, `gameData.ranks`), M5-D8 (converter).
Types: `packages/packs/src/rules.ts` (`RulesFileV2`, `ObjectEntryV2`, `GameDataEntryV2`, `CrateEntryV2`, `ObjectCreationListEntryV2`, `OclStepV2`) and `packages/packs/src/simComponentsV2.ts` (component configs and the descriptor table `COMPONENT_CONFIG_DESCRIPTORS_V2`). Validator: `validateRulesFile` reads the `schema` field and checks a `gen.rules/2` file against the schema-2 shapes (`validateRulesFileV2`); M5 component configs are checked against their descriptors, any other type is not constrained. Schema file: `packages/packs/schemas/rules-v2.schema.json` (rendered from the same tables; the provenance, skin-leftover and report schemas list `crates` too). The importer writes `gen.rules/2` by default; schema 0 and 1 builds stay available (`buildRuleset({ schema })`) for the migration tests.

What changes from `/1`:

- **Thirteen files.** `rules/crates.json` is new; the other twelve keep their names. Kind order (provenance and skin leftovers sort by it): `objects, weapons, armors, locomotors, upgrades, sciences, specialPowers, commandSets, commands, objectCreationLists, factions, gameData, crates`. Weapons, armors, locomotors, upgrades, sciences, special powers, command sets, commands and factions are unchanged.
- **Sources now loaded.** `Data/INI/Rank.ini` (read with the other global stores, so the data fingerprint does not move) and the `CrateData` blocks of `Crate.ini` (before: out of scope). 237,359 property lines on the stock install (237,310 + 49), 0 unaccounted, 0 unresolved.
- **Object natives** (`ObjectNativesV2`, every object carries all of them; defaults are the `ThingTemplate` constructor's):

  | Field | INI key | Default |
  |---|---|---|
  | `buildCompletion` `appearsAtRallyPoint \| placedByPlayer` | `BuildCompletion` | `appearsAtRallyPoint` |
  | `isForbidden`, `isPrerequisite`, `isBridge` | `IsForbidden`, `IsPrerequisite`, `IsBridge` | `false` |
  | `factoryExitWidth`, `factoryExtraBibWidth` | `FactoryExitWidth`, `FactoryExtraBibWidth` | 0 |
  | `maxSimultaneousOfType` | `MaxSimultaneousOfType` (an unsigned short) | 0 (unlimited) |
  | `maxSimultaneousBySuperweaponRule` | `MaxSimultaneousOfType = DeterminedBySuperweaponRestriction` (25 stock superweapons; the count is 0) | `false` |
  | `maxSimultaneousLinkKey` | `MaxSimultaneousLinkKey` | `null` |
  | `fence {width, xOffset}` | `FenceWidth`, `FenceXOffset` | `null` unless one is stated |
  | `skillPointValue` (4 integers, regular to heroic) | `SkillPointValue` | `null`: use the experience value |
  | `enterGuard`, `hijackGuard` | `EnterGuard`, `HijackGuard` | `false` |

  Stock counts: 56 fences, 63 exit widths, 53 limits (28 numeric, 25 by the superweapon rule), 25 link keys, 8 bibs, 4 guards, no `SkillPointValue`.
- **`gameData`** gains eleven economy keys, in the INI's units (percents stay percents: `refundPercent 50`): `valuePerSupplyBox` (default 100), `buildSpeed`, `minDistFromEdgeOfMapForBuild`, `supplyBuildBorder`, `allowedHeightVariationForBuilding`, `minLowEnergyProductionSpeed`, `maxLowEnergyProductionSpeed`, `lowEnergyPenaltyModifier`, `multipleFactory`, `refundPercent` (defaults 0) and `sellPercentage` (default 100), and `ranks[] {level, skillPointsNeeded, sciencesGranted[], sciencePurchasePointsGranted}` from `Rank.ini`. Ranks must be numbered 1, 2, 3 ... in order, as EA's `RankInfoStore` demands (anything else is a `bad-value` error); `RankName` (a label key) goes to the skin leftovers under the block header `Rank N`.
- **`crates`** (`CrateEntryV2`, `CrateData` blocks): `creationChance` (default 0), `veterancyLevel` (`regular | veteran | elite | heroic`, `null` when absent), `killedByType[]` (a KindOf list), `killerScience`, `ownedByMaker`, and `crates[] {object, weight}` from the `CrateObject NAME CHANCE` lines, which append (a repeated key does not replace the earlier one). Stock: 9 entries, 11 weighted objects.
- **Object creation lists** gain `steps[]`, in source order. `CreateObject`, `FireWeapon`, `ApplyRandomForce` and `Attack` become steps (tagged by `kind`); `CreateDebris` is presentation (M5-D3) and goes whole to the skin leftovers; `DeliverPayload` stays verbatim in `unmapped` (M6). Keys of a step nugget that no step field takes stay verbatim under the nugget's header: `ParticleSystem`, `FadeIn`, `FadeOut`, `FadeTime`, `FadeSound` and `DeliveryDecal` in the skin, the rest (`ExtraBounciness`, `ExtraFriction` ...) in `unmapped`.

  `createObject` fields (constructor values of `GenericObjectCreationNugget`): `objects` (**`ObjectNames` keeps the 1st, 3rd, 5th ... token of each line**: EA's `parseDebrisObjectNames` reads and drops every second token), `count` (`Count`, 1), `disposition[]` (`Disposition`, bit list, default `onGroundAligned`; names `likeExisting onGroundAligned sendItFlying sendItUp sendItOut randomForce floating inheritVelocity whirling`), `dispositionIntensity` (0), `offset` (`Offset X:n Y:n Z:n`), `minHealthPercent` / `maxHealthPercent` (100), `minLifetimeMs` / `maxLifetimeMs` (0), `containInsideSourceObject`, `inheritsVeterancy`, `skipIfSignificantlyAirborne`, `requiresLivePlayer` (false), `preserveLayer` (true), `invulnerableTimeMs` (0), `spreadFormation` (false), and the keys the dispositions read: `force {minMagnitude, maxMagnitude, minPitchDeg, maxPitchDeg}` (0), `spinRateDegPerSec`, `yawRateDegPerSec`, `rollRateDegPerSec`, `pitchRateDegPerSec` (-1: not given, derived from the intensity), `orientInForceDirection`, `formation {minDistanceA, minDistanceB, maxDistance}` (0), `putInContainer` (`zh.<object>` or `null`), `ignorePrimaryObstacle`, `diesOnBadLand`. Dead object names are dropped with a `dead-ref` warning (the game skips them: three in stock). `fireWeapon {weapon}`, `applyRandomForce {spinRate, minForce, maxForce, minPitchDeg, maxPitchDeg}`, `attack {numberOfShots (1), weaponSlot (primary), deliveryDecalRadius (0)}`.
- **43 component types** (`SIM_COMPONENT_TYPES_V2`), one mapper each in `packages/importer/src/rules/map/components/{economy,upgrades,contain,lifecycle}.ts`. Durations are in milliseconds (`...Ms`), percents stay percents, references are `zh.<name>`, coordinates are `{x, y, z}` in the object's own space. Defaults are the module data class constructor's; where the constructor names a frame count it is written in milliseconds that the sim's `ceil(ms * 3 / 100)` turns back into the same frames (one frame is 33).

  | Type | EA module | Keys taken (default) |
  |---|---|---|
  | `production` | ProductionUpdate | `MaxQueueEntries` (9), `NumDoorAnimations`, `DoorOpeningTime`, `DoorWaitOpenTime`, `DoorCloseTime`, `ConstructionCompleteDuration` (0), `QuantityModifier NAME [N]` (N 1), `DisabledTypesToProcess` (`held`) |
  | `productionExit.default` | DefaultProductionExitUpdate | `UnitCreatePoint`, `NaturalRallyPoint` (0, 0, 0), `UseSpawnRallyPoint` |
  | `productionExit.queue` | QueueProductionExitUpdate | the two points, `ExitDelay`, `InitialBurst` (0), `AllowAirborneCreation` |
  | `productionExit.supplyCenter` | SupplyCenterProductionExitUpdate | the two points, `GrantTemporaryStealth` |
  | `ai.dozer` | DozerAIUpdate | the AIUpdate fields, `RepairHealthPercentPerSecond`, `BoredTime`, `BoredRange` (0) |
  | `ai.supplyTruck` | SupplyTruckAIUpdate | the AIUpdate fields, `MaxBoxes` (0), `SupplyCenterActionDelay`, `SupplyWarehouseActionDelay` (0), `SupplyWarehouseScanDistance` (100) |
  | `ai.chinook` | ChinookAIUpdate | the truck fields, `UpgradedSupplyBoost` (0), and `upgradedSupplyBoostUpgrade`: `zh.Upgrade_AmericaSupplyLines`, EA's hard-coded name (`ChinookAIUpdate.cpp:1671`), `null` when the ruleset has no such upgrade. The rope keys stay in `unmapped` (M6 combat drop) |
  | `dock.supplyCenter` / `.supplyWarehouse` / `.repair` | SupplyCenterDockUpdate / SupplyWarehouseDockUpdate / RepairDockUpdate | `NumberApproachPositions` (0; -1 is a dynamic queue), `AllowsPassthrough` (true), `geometry`, and `GrantTemporaryStealth` / `StartingBoxes` (1) + `DeleteWhenEmpty` / `TimeForFullHeal` (1 frame) |
  | `onCreate.supplyCenter` / `.supplyWarehouse` | SupplyCenterCreate / SupplyWarehouseCreate | none |
  | `onCreate.grantUpgrade` | GrantUpgradeCreate | `UpgradeToGrant`, `ExemptStatus` |
  | `powerPlant`, `radar`, `overcharge` | PowerPlantUpdate, RadarUpdate, OverchargeBehavior | `RodsExtendTime`; `RadarExtendTime`; `HealthPercentToDrainPerSecond`, `NotAllowedWhenHealthBelowPercent` |
  | `upgrade.*` (15) | ArmorUpgrade, WeaponSetUpgrade, CommandSetUpgrade, MaxHealthUpgrade, LocomotorSetUpgrade, ExperienceScalarUpgrade, WeaponBonusUpgrade, ObjectCreationUpgrade, ModelConditionUpgrade, SubObjectsUpgrade, UnpauseSpecialPowerUpgrade, PassengersFireUpgrade, GrantScienceUpgrade, RadarUpgrade, PowerPlantUpgrade | the upgrade mux (`TriggeredBy`, `ConflictsWith`, `RemovesUpgrades`, `RequiresAllTriggers`) plus: `CommandSet`, `CommandSetAlt`, `TriggerAlt`; `AddMaxHealth`, `ChangeType` (`sameCurrent \| preserveRatio \| addCurrent`); `AddXPScalar`; `UpgradeObject` (an OCL); `ConditionFlag`; `ShowSubObjects`, `HideSubObjects` (lower case); `SpecialPowerTemplate`; `GrantScience`; `DisableProof`. `FXListUpgrade` stays in `unmapped` |
  | `container.transport` / `.overlord` / `.helix` | TransportContain, OverlordContain, HelixContain | `containMax` is `Slots` (the capacity in transport slots; `ContainMax` is not read by a transport), `AllowInsideKindOf` (`infantry`), `ForbidInsideKindOf`, the three `Allow*Inside` (true), `DamagePercentToUnits`, `BurnedDeathToUnits` (true), `ExitDelay`, `NumberOfExitPaths` (1), `PassengersAllowedToFire`, `PassengersInTurret`, `DoorOpenTime` (1 frame), `exitBone` (the position of the bone named by `ExitBone`, `null` when there is none), `exitPaths[]` (one `{start, end}` per `NumberOfExitPaths` from the bones `ExitStart` / `ExitEnd`, or `ExitStart01 ..` when there are several; a missing bone is `null`; `[]` without a bone lookup); transport and helix: `InitialPayload NAME [N]`, `ArmedRidersUpgradeMyWeaponSet`, `HealthRegen%PerSec`; overlord and helix: `PayloadTemplateName` (the first of the list), overlord: `ExperienceSinkForRider` (true). Exit scatter, velocity and orientation keys stay in `unmapped` |
  | `death.spawn` / `.dropCrate` / `.removeUpgrade` | CreateObjectDie, CreateCrateDie, UpgradeDie | the die filter, then `CreationList` + `TransferPreviousHealth`; every `CrateData NAME` line; `UpgradeToRemove` (the first token) |
  | `spawn` | SpawnBehavior | `SpawnNumber`, `SpawnReplaceDelay`, `SpawnTemplateName` (every line appends), `OneShot`, `CanReclaimOrphans`, `AggregateHealth`, `ExitByBudding`, `InitialBurst`, `SlavesHaveFreeWill`, `SpawnedRequireSpawner` |
  | `crate.money` / `.veterancy` / `.unit` | MoneyCrateCollide, VeterancyCrateCollide, UnitCrateCollide | the pickup rules (`ForbidOwnerPlayer`, `BuildingPickup`, `HumanOnly`, `PickupScience`, `RequiredKindOf`, `ForbiddenKindOf`), then `MoneyProvided` + `UpgradedBoost UpgradeType:NAME Boost:N`; `EffectRange`, `AddsOwnerVeterancy` (a boolean), `IsPilot`; `UnitName`, `UnitCount`. The execute-animation keys stay in `unmapped` |
  | `autoHeal` | AutoHealBehavior | the upgrade mux, `StartsActive`, `SingleBurst`, `HealingAmount`, `HealingDelay` (never), `StartHealingDelay`, `Radius`, `AffectsWholePlayer`, `SkipSelfForHealing`, `KindOf` (**empty list = every kind**), `ForbiddenKindOf` |
  | `baseRegenerate` | BaseRegenerateUpdate | none (the rate and delay are `gameData`) |

  `MODULE_MAP` marks these 43 rows `partial` until a work package ports them: WP-C has ported `container.transport`, `container.overlord`, `container.helix`, `death.spawn`, `death.dropCrate`, `crate.money`, `crate.veterancy`, `crate.unit`, `autoHeal` and `baseRegenerate` (`spawn` stays `partial`: only its one-shot mode runs). The behaviour inventory (`docs/plans/behaviour-inventory.*`) is regenerated with `npm run inventory`.
- **Dock and container geometry** comes from the install's models (decision M5-D2). The mapper takes the default-state model of each model-drawing `Draw` module of the object (`DefaultConditionState`, else the first state), reads the model's HLOD hierarchy through `@threat-command/formats` (`rules/bones.ts`), composes the pivots into model-space bind-pose positions and looks bones up the way `Drawable::getPristineBonePositions` does: the first draw module that has the bone wins. A dock's `geometry` is `{start, action, end, waiting[]}` from `DockStart`, `DockAction`, `DockEnd` and, unless the dock is dynamic, `DockWaiting01 ..` up to `NumberApproachPositions` (a bone that is missing is `null`, the waiting list ends at the first gap). `geometry` is itself `null` only when no bone lookup was available (a migration without `--data`). A transport's `exitBone` is the position of the bone its `ExitBone` names and its `exitPaths` the exit bones of `OpenContain::exitObjectViaDoor` (96 stock containers, 164 bones found). Stock: 15 supply centers, 5 warehouses and 17 repair docks; the USA supply center has nine waiting bones, the China center, the supply dock and the piles have none (a dynamic queue).
- **Converter:** `threat-command migrate-rules --to 2 --in <v1 packs> --out <v2 packs> [--data <zhDir>]` re-runs the v2 mappers over the v1 `unmapped` lines (`packages/importer/src/rules/migrateV2.ts`) and writes `rules/*.json`, `provenance.json` and `zh-skin/unmapped.json`. With `--data` the ranks, the crates and the bones come from the install and the result equals a fresh v2 import byte for byte (checked on the stock install by `tests/realdata/econ.real.test.ts` GEN-C-E11 and on synthetic data by `tests/pipeline/migrateV2.test.ts`). Without it: `gameData.ranks` is `[]`, `rules/crates.json` is an empty file and every dock and container `geometry` is `null`, each with a warning. The creation lists' debris is moved into the skin leftovers either way.
- **Tests:** every component type has a hand-written block with a literal expected config (`tests/rules/map/components.v2.test.ts`); the natives, ranks, crates and creation list steps are pinned in `tests/rules/map/natives.v2.test.ts`; `tests/realdata/econ.real.test.ts` compares 36,000 values with an independent reading of the INI and the W3D (`tests/realdata/oracle/econOracle.ts`): the economy keys (11), the ranks (20), the crates (54), the natives of all 2,114 objects (27,482), and 8,000+ component and bone values with the row count of every group asserted.
- **The sim reads v1 and v2:** `compileContent` gives a v1 pack the defaults of the template constructor for every new field (`docs/components/content-units.md`), so the M4 scenarios run on either.

## `gen.rules/3` (Milestone 6)

Decision M6-D3. Types: `packages/packs/src/rules.ts` (`RulesFileV3`, `SkirmishAiEntryV3`, `GameDataEntryV3` ...), M6 component configs and descriptors: `packages/packs/src/simComponentsV3.ts`, validators and the JSON Schema
`schemas/rules-v3.schema.json`: `validateRulesFileV3` (`validateRulesFile` dispatches on the `schema` literal). Every earlier version stays valid and keeps validating.

- **Kinds.** The thirteen of `gen.rules/2` plus `skirmishAi` (one entry per playable faction, `id` the faction id).
- **`gameData`** gains `aiData` (the `AIData.ini` skirmish globals in the INI's units: seconds, rates, radii) and `vision` (`unlookPersistDurationMs`, `fogAlpha`, `shroudAlpha`, `shroudColor`). The content compiler converts them to `GameData.ai` and `GameData.vision` (ticks).
- **Objects** keep the v2 shape; `components` may carry the 15 new types (`parkingPlace`, `countermeasures`, `assistedTargeting`, `flammable`, `fireWeapon.periodic`, `death.fireWeapon`, `squish`, `horde`, `propagandaTower`, `container.heal`,
  `autoFindHealing`, `onCreate.veterancy`, `onCreate.lockWeapon`, `stealth`, `stealthDetector`), each validated against its descriptor. `parkingPlace` carries the airfield geometry (`runways`, `slots`, `heliPad`; empty arrays without the models' bones); the content compiler also exposes it as `TemplateDef.parking`.
- **`skirmishAi`** entries: `sideInfo`, `buildList`, `teams`, `scripts` (conditions and actions `{kind, args}` with the argument tokens `{cmp}`, `{area}`, `{player}`, `{team}`), `objectLists`, `attackPrioritySets`, `unsupported` (the import ledger), and the optional `doctrine` (`{ features: [...] }`, any of `ledger`, `composition`, `abilities`, `powers`, `purchases`, `support`; written only by the 2050 compiler, never by the Zero Hour importer; no block or no feature means the plan engine alone). Durations are seconds (`delaySeconds`) or frames (`initialIdleFrames`).
- **Converter.** `upgradeRulesFileV2` (`@threat-command/packs`) is the pure part of `threat-command migrate-rules --to 3` (importer `rules/migrateV3.ts`): every file's schema literal changes, `gameData` gains the stock AIData and vision values, `skirmishAi` is an empty file. A gen.rules/2 pack names the new module types with an
  **empty config** (no mapper existed), and an empty config is not valid at schema 3: WP-C's mappers fill them from each component's `unmapped` rows; the migration reports how many it could not (`migrate-v3-unmapped-components`). The sim treats a `parkingPlace` with no `slots` as having no geometry.
- **Roster** is not a pack kind: `content/rosters/zh-core-m6.json` (`gen.roster/0`), see `docs/components/roster-filter.md`.


### What the importer writes (WP-C)

`buildRuleset` defaults to schema 3 (`schema: 2` still produces the v2 pack); `threat-command import --profile stock` writes `gen.rules/3` and the skin additions `audio/events.json` (`audio.md`), `ui/multiplayer.json` (`ui-m6.md`).

**Components.** The 15 mappers (`importer/src/rules/map/components/m6.ts`) read every key the engine uses and leave only presentation keys in `unmapped` (on the stock install: the stealth detector's `PingSound`, `LoudPingSound` and `IR*ParticleSys*` keys). Durations are ms (`*Ms`), constructor defaults of EA apply when a key is absent (flammable limit 20, expiration 2000 ms; propaganda scan 3333 ms (100 frames), heal 1% and 2%; auto find healing never 0.95, always 0.25; horde update 1000 ms, rub-off 20). `parkingPlace` carries the geometry read from the airfield model's bones (`Runway<c>Park<r>Han`, `Runway<c>Parking<r>`, `Runway<c>Prep<r>`, `RunwayStart<c>`, `RunwayEnd<c>`, `HeliPark01`; slots row-major, `runway` the column) and needs `--data`. `container.heal` is the OpenContain core plus `timeForFullHealMs`.

**`gameData`.** `aiData` (the `AIData.ini` globals) and `vision` (`UnlookPersistDuration` -> `unlookPersistDurationMs`, `FogAlpha`, `ShroudAlpha`, `ShroudColor`).

**`skirmishAi`.** One entry per faction with a skirmish script list: 12 on the stock install (America, China, GLA and the nine generals; each keyed by the faction id `zh.Faction<X>` of the list `Skirmish<X>`). Source: `Data/Scripts/SkirmishScripts.scb` (a loose file; `formats/src/scripts` reads it) and `AIData.ini` (`SideInfo`, `SkirmishBuildList`, keyed by the faction's side).
- `sideInfo`: `gatherers {easy, normal, hard}`, `baseDefense` (template id of `BaseDefenseStructure1`), `skillSets`.
- `buildList`: the structures with `pos` **relative to the last command-centre entry** (EA translates the list around it in `adjustBuildList`), 4 decimals, `angleDeg`, `rebuilds`, `initiallyBuilt`, `automatic`.
- `teams`: every `ScriptTeams` dict owned by the list (`units` for the slots with a type and a maximum above 0, priority numbers, `productionCondition`, `onCreate`, `onDestroyed`, `onIdle`, `enemySighted`, `allClear`, `onUnitDestroyed`, `genericHooks`, `attackCommonTarget`, `destroyedThreshold`, `singleton`, `initialIdleFrames`, flags). A missing production-condition script means the team is never built.
- `scripts`: `name`, `active`, `oneShot`, `subroutine`, `delaySeconds`, `difficulties`, `when` (OR of AND lists; an empty OR is dropped), `then`, `otherwise`. **Group flags are folded in**: a script is `active` only when its group is, `subroutine` when its group is (the stock file has no inactive group, no subroutine group and no group target in an enable or call action; a group-targeted action would be reported as unsupported).
- `objectLists` and `attackPrioritySets` are folded at import (`OBJECTLIST_ADDOBJECTTYPE`, `SET_ATTACK_PRIORITY_THING`; the default priority is 1, the last write wins).

**Compiled vocabulary** (importer `rules/map/skirmishAi/vocabulary.ts`; the engine's list is `docs/components/skirmish-ai.md`). Argument tokens: `{cmp: lt|le|eq|ge|gt|ne}`, `{player: 'this'|'enemy'|{named}}`, `{team: 'this'|'default'|{named}}`, `{area: 'myInner'|'myOuter'|'enemyInner'|'enemyOuter'|{map: name}}`; an object type is a `zh.` template id or an object-list name. Semantics fixed by the importer:
- `PLAYER_HAS_CREDITS` is EA's `n <cmp> money`; the compiler **flips the comparison** so that every comparison reads `actual <cmp> n`: `credits [{cmp}, n, {player}]`. `BUILT_BY_PLAYER` is `builtByPlayer [objects, {cmp ge}, 1, {player}]`.
- `SET_TIMER` is in frames; `SET_MILLISECOND_TIMER` takes seconds as a REAL and is converted with float32 arithmetic, `ceil(fround(fround(s * 1000) * fround(30 / 1000)))` (8.1 s is 244 frames, float64 would give 243).
- Orders: `hasObjectCount [objects, {cmp}, n, {player}]`, `incrementCounter [name, n]`, `teamPartialUseCommandButton [{team}, percent, button]`, `teamInsideArea [team, area, surfaces, 'partially'|'outsideEntirely']`, `buildSupplyCenter [{player}, template, minCash]`.
- Kinds named as the rule engine names them (`teamMergeInto`, `teamUseCommandButtonAbility`, `skirmishFireSpecialPowerAtMostCost`); the full table is in the importer's vocabulary and tested by `tests/rules/map/skirmishAi.test.ts`.
- `unsupported` is the import ledger: per faction, the kinds no interpreter implements and the number of scripts using them. At gen.rules/4 the ledger of the USA and China lists (and of the generals') is empty: `skirmishFireSpecialPowerAtMostCost`, `teamEnterNamed`, `RECRUIT_TEAM`, `TEAM_STOP_SEQUENTIAL_SCRIPT`, `TEAM_ALL_USE_COMMANDBUTTON_ON_NEAREST_OBJECTTYPE` and `SKIRMISH_WAIT_FOR_COMMANDBUTTON_AVAILABLE_ALL` have rows now; the GLA lists still count the raw kinds they use (GLA is outside the roster). At gen.rules/3 the old ledger was the two kinds `skirmishFireSpecialPowerAtMostCost` (11 and 9 scripts) and `teamEnterNamed` (24 and 24). `threat-command import` prints the ledger and exits 1 only on a parse failure of the `.scb`.

**Migration.** `threat-command migrate-rules --in <v2 pack> --out <dir> --to 3 [--data <install>]`: every file's schema literal changes, the 15 module types are remapped from each component's `unmapped` rows, `gameData` gains the AIData and vision values from its own `unmapped` rows. With `--data` the parking geometry and the `skirmishAi` kind are produced too and the result equals a fresh import file for file (tested on the stock install); without it they stay absent and the run lists them in a warning (`migrate-v3-unmapped-components` counts the components it could not map).

**Validator relaxations** made on real data: a team may name a script that no script list defines (the stock file does; reported as a warning at import), and a script may have no AND group after empty ones are dropped.

## `gen.rules/4` (Milestone 6b)

Decision M6b-D2; the page is [ruleset-v4.md](ruleset-v4.md) (what changed, what the importer writes, the migration). In short: `specialPowers` gain the five view and targeting fields, `factions` the purchase and shortcut command sets, creation lists the `deliverPayload` step, and objects the 57 M6b component types with strict descriptors (`packages/packs/src/simComponentsV4.ts`). `threat-command import` writes it by default; `threat-command migrate-rules --to 4` converts a `gen.rules/3` pack.
