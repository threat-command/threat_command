# Milestone 2 — Rules import and behaviour inventory: implementation plan

Oct 18, 2026 · systems-architect-planner · for repo commit `ef8ddb4`

Status of claims: **[verified]** means checked against EA's GPL source in `.ref/CnC_Generals_Zero_Hour/GeneralsMD` or against solar.io's install (profile `stock`) with throwaway scripts. Raw numbers are in [milestone-2-inventory-probe.md](milestone-2-inventory-probe.md). **[unverified]** marks an estimate or an assumption the coder must confirm.

**Gate:** every Zero Hour object imports into `zh-rules`, and the module-to-component mapping table exists with usage counts. Done means the gate passes on the stock install.

---

## 1. Summary

Milestone 2 turns the stock INI into a complete, engine-native ruleset and measures how big the behaviour port is.

1. **Inventory (sizes the project).** Stock data declares **205 module types in 16,065 declarations** across 2,114 objects (176 behaviour, 7 body, 18 draw, 4 client-update types) [verified]. EA registers 223 types; 18 are unused. The USA-vs-China matchup reaches 204 objects and **126 non-draw module types**. Grouped into engine components (16 families plus 76 one-to-one components), the rules side is about **197 agent-days for USA vs China** and 281 for everything, plus about 45 for engine core (pathfinding, AI states, weapons, locomotion). Section 10 has the breakdown.
2. **Ruleset schema v0** in `@threat-command/packs`: one file per entry kind under `zh-rules/rules/` (objects, weapons, armours, locomotors, upgrades, sciences, special powers, command sets, commands, object creation lists, factions). Native fields cover everything fidelity layer 1 checks (costs, build times, ranges, speeds, armour percentages, damage, reload, clip, health, vision) plus build trees. Everything else is kept verbatim in `unmapped`. Presentation data (draws, sounds, cameos, FX) goes to `zh-skin/unmapped.json`, never into the ruleset (principle 4).
3. **Importer.** A resolver replays Zero Hour's load semantics exactly (default-template copy, reskins, module clearing by interface mask, inheritable and overrideable modules, set replacement, keyed `Locomotor` lines, per-store redefinition rules). Mappers turn resolved entries into v0 entries. A **property ledger** proves that each of the 235,707 source property lines lands in a native field, `unmapped`, the skin, or is superseded exactly as the game supersedes it.
4. **Numbers keep the INI's own units.** No numeric conversion at import: a native value is the INI token read the way EA's parser reads it, so "matches the INI exactly" means `===`. The unit is in the field name (`buildTimeSec`, `clipReloadMs`, `turnRateDegPerSec`). Conversion to ticks and radians belongs to the sim, and the spec records EA's exact formulas.
5. **Single source of truth for the mapping:** `MODULE_MAP` in `@threat-command/importer` (223 rows). `threat-command inventory` renders it, with usage counts from the data, into the committed `docs/plans/behaviour-inventory.md`; a test fails if any module type in stock data has no row, and another fails if the committed doc is stale.

Main trade-offs: (a) files per kind with flattened entries are large (the objects file is tens of MB [unverified estimate]) but simple, diffable and lossless; (b) units copied as written trade unit uniformity for exactness; (c) families merge only class hierarchies where Zero Hour allows one module of the kind per object, so the component set stays close to 1:1 as the architecture asks.

---

## 2. Context and requirements

### 2.1 User journeys

- **J1 Import.** `npm run threat-command -- import --data <zh> --out <dir> --profile stock` writes `zh-rules/rules/*.json`, `zh-rules/provenance.json`, `zh-skin/unmapped.json`, `rules-report.json`, alongside the Milestone 1 output, and exits 0.
- **J2 Inventory.** `npm run inventory` (needs `GEN_ZH_DATA`) regenerates `docs/plans/behaviour-inventory.md` and `.json`. solar.io or a future agent reads it to plan Milestones 4–6.
- **J3 Look something up.** Given `zh.AmericaTankCrusader`, read its cost, health, weapon sets and locomotors from `rules/objects.json`, follow `zh.CrusaderTankGun` into `rules/weapons.json`, and find the source line in `provenance.json`.
- **J4 Trust.** `npm run test:real` proves layer-1 values equal the INI, every property is accounted for, and the module map covers the data.

### 2.2 Non-functional requirements

| Area | Requirement |
|---|---|
| Fidelity | Native layer-1 values `===` the INI value as EA's parser reads it (section 6.4) for every entry. 0 unaccounted properties. 0 unresolved native references. |
| Separation | No Zero Hour name, INI key or enum spelling in any native field (outside `unmapped`, ids and opaque keys). Presentation fields never in `zh-rules`. |
| Determinism | Same inputs, importer version and Node major → byte-identical files, including the inventory doc. |
| Browser safety | Resolver, mappers and inventory collection live in the browser-safe part of `@threat-command/importer` (no `fs`); only the CLI writes files. |
| Performance [unverified targets] | Rules phase adds under 20 s to `threat-command import` on crichton; `threat-command inventory` under 30 s. |
| Safety | The install is read-only. Synthetic fixtures only. The committed inventory holds names, counts and engine mappings, never INI values. |
| Ops | Local CLI only. No ports, services, secrets, auth or LLM. Same justified infrastructure deviation as Milestone 1 (plan M1 section 2.3). |

### 2.3 Constraints and assumptions

- Stack and conventions from Milestone 1 (TypeScript 7, Vitest 5, extensionless relative imports, workspace packages export `./src/index.ts`).
- The INI tree parser needs **no change**: every rules file parses with 0 errors and 0 warnings [verified].
- `docs/units/` and `docs/skins/` belong to another session. This milestone reads `docs/units/drone-operator.md` but never writes there.
- Assumption: stock = profile `stock` (D8 from Milestone 1). Loose `Data/INI/*.ini` files stay ignored (only `GameData.ini` is affected, and GameData is out of scope; Q5).

---

## 3. Verified facts the design rests on

### 3.1 Inventory headline [verified]

| Item | Count |
|---|--:|
| Objects (1,868 in `Object/`, **11 in `Crate.ini`**) + reskins | 1,879 + 235 = **2,114** (plus `DefaultThingTemplate`) |
| Weapons / armours / locomotors | 363 / 53 / 182 |
| Upgrades | 81 defined (one name defined twice) + `DefaultUpgrade` + 3 built-in veterancy upgrades |
| Sciences / special powers | 96 / 79 (+ `DefaultSpecialPower`) |
| Command sets / command buttons | 472 / 820 |
| Object creation lists | 294 (one name defined twice) |
| Player templates | 15 (13 playable) |
| Module types used / registered | 205 / 223 |
| Module declarations | 16,065 (Behavior 11,560, Body 1,547, Draw 2,897, ClientUpdate 61) |
| Property lines in rules stores | 235,707 (Draw blocks 129,784 of them) |
| Top modules | W3DModelDraw 2,327 · SlowDeathBehavior 1,493 · ActiveBody 1,160 · FXListDie 1,071 · FlammableUpdate 827 · DestroyDie 755 · PhysicsBehavior 708 · TransitionDamageFX 698 · CreateObjectDie 566 · AIUpdateInterface 510 |
| Concentration (non-draw) | top 10 types = 60.6% of object–type uses; top 40 = 85.9%; top 100 = 96.7% |
| Reachable from USA + China | 204 objects, 101 weapons, 71 locomotors, 39 upgrades, 113 OCLs, 126 non-draw module types |

Milestone 1 loaded objects only from `Default/Object.ini` and `Object/*.ini`, so the 11 crates in `Crate.ini` were missing. EA loads `Crate.ini` through `TheCrateSystem` after the thing factory, and `INI` dispatches its `Object` blocks to the thing factory (`GameEngine.cpp:482, 507`). They are real objects and must be imported.

### 3.2 Object resolution [verified, `ThingFactory.cpp`, `ThingTemplate.cpp`]

1. `Object X`: start as a copy of `DefaultThingTemplate`, flag everything "copied from default" (`newTemplate`, `setCopiedFromDefault`), then parse X's own lines in order.
2. `ObjectReskin X P`: copy P as it stands (P must already exist), flag everything copied, then parse only the reskin field table: `Draw`, `Geometry*`, `FenceWidth`, `FenceXOffset`, `MaxSimultaneousOfType`, `MaxSimultaneousLinkKey` (stock reskins use exactly these).
3. **Modules.** Each `Behavior`/`Body`/`Draw`/`ClientUpdate` block first calls `clearCopiedFromDefaultEntries(mask)`: every *copied* module whose interface mask overlaps the new module's mask is removed, except
   - `InheritableModule` modules are kept, unless the tag is `ModuleTag_DefaultAutoHealBehavior` and the object is not trainable (then removed);
   - `OverrideableByLikeKind` modules are removed only if the new module has the same type name, or the object is any of an immune KindOf list (AIRCRAFT, SHRUBBERY, STRUCTURE, BRIDGE … 16 kinds), or is none of VEHICLE, INFANTRY, PORTABLE_STRUCTURE, SCORE.
   - An AI module data (`isAiModuleData`, the `AIUpdate` family) also removes any existing AI module (`clearAiModuleInfo`), copied or not.
   - `Body` must be a body-interface module; other slots must not be.
4. `DefaultThingTemplate` supplies `Body InactiveBody`, `Behavior DestroyDie`, `Draw W3DDefaultDraw`, an inheritable `AutoHealBehavior` (veterancy healing), an overrideable `StealthUpdate` (GPS scrambler), empty `WeaponSet`, `ArmorSet` and `UnitSpecificSounds`, and 38 fields. So 333 objects keep `InactiveBody`, and `DestroyDie` survives only on objects with no die-interface module.
5. `AddModule`, `RemoveModule`, `ReplaceModule` (by tag; replacement must keep the type) exist in EA but **never appear in stock data**. `InheritableModule` and `OverrideableByLikeKind` appear only in `DefaultThingTemplate`.
6. `WeaponSet` / `ArmorSet`: the first own set clears the copied sets, then each set is appended. `Prerequisites` blocks append (`initFromINI` on the shared vector). `Locomotor = <SET> <loco>…` is stored on the AI module data, keyed by set; re-specifying a set is an error; `None` tokens are skipped. Every stock `Locomotor` line follows the AI module.
7. Fields are last-wins except parsers that accumulate or modify: `KindOf` and other `BitFlags` (`NONE`, plain list replaces, `+X`/`-X` modify, never mixed), `Locomotor` (keyed by set). Within stock objects, 16 keys repeat inside one block (Locomotor in 214 objects; the rest are last-wins: Shadow, ExperienceValue, CommandSet …).
8. No `#define`, `#include` or `ChildObject` in EA's INI code or in stock data.

### 3.3 Other stores [verified]

| Store | Default template | Redefinition | Field rules worth knowing |
|---|---|---|---|
| Weapon | none (constructor defaults) | none in stock | `DelayBetweenShots` single ms or `Min:a Max:b`, `%d` (so `250.0` → 250); `WeaponBonus`, `ScatterTarget` accumulate; `FireFX`/`VeterancyFireFX` (and the OCL/exhaust pairs) set all levels vs one level, so order matters |
| Armor | `clear()` sets all 38 types to 100% | clears and re-parses | `DEFAULT` sets all types at that point; a later specific line overrides; 18 armours have no `DEFAULT` |
| Locomotor | constructor | — | `validate()`: negative `*Damaged` values become the undamaged value; WINGS with `MinSpeed`/`MinTurnSpeed` ≤ 0 become 0.01 |
| Upgrade | copies `DefaultUpgrade` (Type PLAYER, BuildTime 5.0, BuildCost 500) | **overlays** onto the existing template | 47 upgrades omit `Type`; veterancy upgrades VETERAN/ELITE/HEROIC are created in code (OBJECT, cost 0, time 0) and referenced by data |
| SpecialPower | copies `DefaultSpecialPower` | — | |
| ObjectCreationList | none | **clears** and re-parses | nuggets are nested blocks: CreateDebris, CreateObject, DeliverPayload, ApplyRandomForce, FireWeapon, Attack |
| Object | `DefaultThingTemplate` | duplicate is a debug crash | |

Reference integrity in stock: every native-kind reference resolves with identical case (EA name keys use `strcmp`). Five upgrade names used inside modules are undefined in `Upgrade.ini`: two are the built-in veterancy upgrades, three are dead references (`Upgrade_AmericaHallfireDrone`, `Upgrade_ChinaWGUraniumShells`, `Upgrade_ChinaFusionReactors`). Four names collide across kinds (three Object/CommandSet, one Object/Weapon).

### 3.4 How EA reads layer-1 values [verified, `INI.cpp`, `GameCommon.h`, store field tables]

| Value | INI key | EA parser | Read as |
|---|---|---|---|
| Object cost / refund | BuildCost, RefundValue | `parseUnsignedShort` | `%d` int |
| Object build time | BuildTime | `parseReal` | seconds (float) |
| Upgrade cost / time | BuildCost, BuildTime | `parseInt`, `parseReal` | int, seconds |
| Vision | VisionRange, ShroudClearingRange | `parseReal` | distance; ShroudClearingRange −1 (constructor) means "use VisionRange" (`Object.cpp:296`) |
| Health | MaxHealth, InitialHealth (body modules) | `parseReal` | |
| Weapon range, damage, radii | AttackRange, MinimumAttackRange, PrimaryDamage … | `parseReal` | |
| Reload | DelayBetweenShots; ClipReloadTime | `parseShotDelay` (`%d`); `parseDurationUnsignedInt` (`%u`) | ms |
| Clip | ClipSize | `parseInt` | |
| Projectile speed | WeaponSpeed | `parseVelocityReal` | distance/s |
| Locomotor speed, accel, turn | Speed…, Acceleration/Braking/Lift…, TurnRate… | velocity / acceleration / angular-velocity parsers | /s, /s², deg/s |
| Armour | `Armor = TYPE N%` | `scanPercentToReal` | percent (`%` is a separator) |

EA stores these as float32 and converts them to per-frame units at load. The sim (Milestone 4) must reproduce that exactly, and two facts were checked exhaustively: `ceil(ms × 0.03f)` equals `ceil(ms × 3 / 100)` for every ms 0–600,000; but build frames `Int(BuildTime × 30)` in float32 differ from decimal arithmetic for 139 of the 6,001 values 0.0–600.0 (BuildTime 2.1 → 62 frames in EA, 63 in exact decimal). That is why v0 stores the INI value untouched and leaves conversion, with `Math.fround` where EA rounds, to the sim (section 6.4).

---

## 4. Architecture overview

### 4.1 Data flow

```
 VFS (M1) ─► rules/source/loadRulesSource ─────────────────────────────► RulesSource
             • reads Default/Object, Object/*, Crate, Weapon, Armor,        entries: ResolvedEntry[]  (per kind, effective
               Locomotor, (Default/)Upgrade, Science, (Default/)SpecialPower,          fields/blocks/modules with file:line)
               CommandSet, CommandButton, (Default/)ObjectCreationList,      properties: PropertyRef[] (every source line)
               PlayerTemplate in EA order (§6.2)                             superseded: PropertyRef[]
             • replays EA semantics (§3.2, §3.3) using MODULE_MAP masks
                    │
                    ▼
 rules/buildRuleset ─► for each entry: EntryCursor (take / rest) ─► rules/map/MAPPERS[kind] ─► v0 entry + skin leftovers
        │                         └──── marks PropertyLedger (native | unmapped | skin | superseded)
        ▼
 RulesetBuild { rules/<kind>.json ×11, zh-skin/unmapped.json, provenance.json, rules-report.json }
        │                                                        ▲
        └─► pipeline/importPacks (writes, validates with @threat-command/packs) │ rules/inventory (collect + render) ─► threat-command inventory
                                                                    └── MODULE_MAP (single source of truth)
```

### 4.2 File layout and owners (section 9 has the work packages)

```
packages/packs/src/
  rules.ts                         (P0)  v0 types: rules files, skin unmapped, provenance, rules report
  validateRules.ts                 (B)   validators (stub in P0)
  validate.ts                      (B)   SHAPES table gains the v0 shapes
  index.ts                         (P0)  adds exports
packages/packs/schemas/  rules.schema.json skin-unmapped.schema.json provenance.schema.json rules-report.schema.json (B)
packages/packs/tests/    rulesValidate.test.ts, samples.ts, schemaSync.test.ts (B)

packages/importer/src/rules/
  contracts.ts index.ts            (P0)
  moduleMap.ts                     (C)   MODULE_MAP, 223 rows (stub in P0)
  source/  loadRulesSource.ts iniOrder.ts resolveObjects.ts moduleOps.ts stores.ts mergeRules.ts   (A)
  ledger.ts cursor.ts buildRuleset.ts provenance.ts report.ts                                       (A)
  map/     index.ts tokens.ts names.ts domains.ts refs.ts components.ts objects.ts weapons.ts
           armors.ts locomotors.ts upgrades.ts sciences.ts specialPowers.ts commandSets.ts
           commands.ts objectCreationLists.ts factions.ts                                          (B)
  inventory/ index.ts collect.ts reach.ts render.ts                                                 (C)
packages/importer/src/ini/objects.ts           (A)  loads Crate.ini objects too
packages/importer/src/catalog/buildUnits.ts    (A)  KindOf via BitFlags semantics
packages/importer/src/pipeline/importPacks.ts  (A)  writes the rules outputs
packages/importer/src/cli.ts                   (C)  adds `threat-command inventory`
packages/importer/tests/rules/{source,ledger,cursor,buildRuleset}*  (A)   tests/rules/map/* (B)
packages/importer/tests/rules/{moduleMap,inventory}.test.ts          (C)
packages/importer/tests/pipeline/import.synthetic.test.ts, syntheticInstall.ts (A); cli.test.ts (C)
packages/importer/tests/realdata/ini.real.test.ts (A); rules.real, layer1.real, inventory.real, oracle/* (C)
scripts/check-module-map.mjs   (C)  .ref-gated: registered set, interface masks, LOC
docs/formats/ruleset.md (B, new) · docs/formats/pack.md (B, layout) · docs/plans/behaviour-inventory.{md,json} (C, generated)
package.json (P0: script `inventory`) · docs/decisions.md (P0: ADRs once decided)
```

### 4.3 Pack layout after Milestone 2

```
packs/zh-rules/pack.json  units.json  provenance.json
               rules/objects.json weapons.json armors.json locomotors.json upgrades.json sciences.json
                     specialPowers.json commandSets.json commands.json objectCreationLists.json factions.json
packs/zh-skin/ … (as M1) … unmapped.json
packs/import-report.json  rules-report.json
```

`units.json` (`gen.units/0`) stays as the viewer's catalog, now built from the same resolved objects (so it gains the 11 crates). Retiring it in favour of `rules/objects.json` is a later decision (Q11).

---

## 5. Phase-0 contracts (exact)

### 5.1 `@threat-command/packs/src/rules.ts`

```ts
// Ruleset v0: the engine-facing rules. Engine names only; source data the engine does not run yet
// stays in `unmapped`, verbatim. Spec: docs/formats/ruleset.md.

/** One verbatim source line or block. A field is its tokens joined by single spaces ("MaxHealth 480.0");
 *  tokens never contain spaces or '=', so this is lossless at token level. A block keeps its header
 *  tokens ("Behavior SlowDeathBehavior ModuleTag_04") and its entries in source order. */
export type UnmappedEntryV0 = string | UnmappedBlockV0;
export interface UnmappedBlockV0 { block: string; entries: UnmappedEntryV0[] }

export type JsonValueV0 = null | boolean | number | string | JsonValueV0[] | { [key: string]: JsonValueV0 };

export type RulesKindV0 = 'objects' | 'weapons' | 'armors' | 'locomotors' | 'upgrades' | 'sciences'
  | 'specialPowers' | 'commandSets' | 'commands' | 'objectCreationLists' | 'factions';

/** zh-rules/rules/<kind>.json. Entries sorted by id (UTF-16 code units); ids unique within the file. */
export interface RulesFileV0<E extends { id: string } = { id: string }> { schema: 'gen.rules/0'; kind: RulesKindV0; entries: E[] }

export interface CostV0 { money: number; buildTimeSec: number }
/** All entries must hold. `anyOfObjects`: at least one of these objects exists. */
export type PrerequisiteV0 = { anyOfObjects: string[] } | { science: string };
/** `key` = the set's conditions sorted and joined by '+', '' for none; stable overlay address. */
export interface ArmorSetV0 { key: string; conditions: string[]; armor: string | null }
export type WeaponSlotNameV0 = 'primary' | 'secondary' | 'tertiary';
export interface WeaponSetV0 { key: string; conditions: string[]; weapons: { slot: WeaponSlotNameV0; ref: string }[]; shareReloadTime: boolean; lockSharedAcrossSets: boolean; unmapped: UnmappedEntryV0[] }
export type LocomotorSetNameV0 = 'normal' | 'normalUpgraded' | 'freefall' | 'wander' | 'panic' | 'taxiing' | 'supersonic' | 'sluggish';
export interface LocomotorSetV0 { set: LocomotorSetNameV0; refs: string[] }
/** One per source behaviour/body module. `key` is the module tag, opaque and unique within the entry.
 *  `type` is the engine component type from the module map ('body.active', 'slowDeath.jet', 'lifetime').
 *  `unmapped` holds at most one block: the module verbatim minus the fields already in `config`. */
export interface ComponentV0 { key: string; type: string; config: { [field: string]: JsonValueV0 }; unmapped: UnmappedEntryV0[] }
/** Native config of every `body.*` component in v0. */
export interface BodyConfigV0 { maxHealth: number; initialHealth: number }

export interface ObjectEntryV0 {
  id: string; label: string | null;
  faction: string; general: string | null; category: string; kinds: string[];
  cost: CostV0 & { refund: number };
  buildable: 'yes' | 'ignorePrerequisites' | 'no' | 'aiOnly';
  prerequisites: PrerequisiteV0[];
  buildVariations: string[];
  commandSet: string | null;
  vision: { range: number; shroudClearRange: number; revealToAllRange: number };
  energy: { production: number; bonus: number };
  transportSlots: number;
  crush: { crusherLevel: number; crushableLevel: number };
  experience: { value: number[]; required: number[]; trainable: boolean };   // 4 levels each
  geometry: { shape: 'sphere' | 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number; small: boolean };
  armorSets: ArmorSetV0[]; weaponSets: WeaponSetV0[]; locomotorSets: LocomotorSetV0[];
  components: ComponentV0[];
  unmapped: UnmappedEntryV0[];
}
export interface WeaponEntryV0 {
  id: string;
  damage: { primary: number; primaryRadius: number; secondary: number; secondaryRadius: number; type: string; deathType: string };
  range: number; minRange: number;
  projectile: string | null; projectileSpeed: number;
  delayBetweenShotsMs: { min: number; max: number };
  clipSize: number; clipReloadMs: number; autoReload: 'yes' | 'no' | 'returnToBase';
  preAttackDelayMs: number; preAttackType: 'perShot' | 'perAttack' | 'perClip';
  radiusDamageAffects: string[];
  targets: string[];                                    // set anti-mask bits: 'ground', 'airborneVehicle', …
  bonuses: { condition: string; field: string; percent: number }[];
  unmapped: UnmappedEntryV0[];
}
export interface ArmorEntryV0 { id: string; damagePercent: { [damageType: string]: number } }   // all 38 types, keys sorted
export interface LocomotorEntryV0 {
  id: string; surfaces: string[];
  speed: number; speedDamaged: number; minSpeed: number; minTurnSpeed: number;          // distance/s
  acceleration: number; accelerationDamaged: number; braking: number;                    // distance/s²
  lift: number; liftDamaged: number;                                                     // distance/s²
  turnRateDegPerSec: number; turnRateDamagedDegPerSec: number;
  preferredHeight: number; appearance: string; zAxis: string;
  unmapped: UnmappedEntryV0[];
}
export interface UpgradeEntryV0 { id: string; label: string | null; type: 'player' | 'object'; cost: CostV0; builtin: boolean; unmapped: UnmappedEntryV0[] }
export interface ScienceEntryV0 { id: string; label: string | null; prerequisites: string[]; purchaseCost: number; grantable: boolean; unmapped: UnmappedEntryV0[] }
export interface SpecialPowerEntryV0 { id: string; power: string; reloadMs: number; requiredScience: string | null; publicTimer: boolean; sharedSyncedTimer: boolean; unmapped: UnmappedEntryV0[] }
export interface CommandSetEntryV0 { id: string; slots: { slot: number; command: string }[]; unmapped: UnmappedEntryV0[] }
export interface CommandEntryV0 {
  id: string; action: string;                                   // 'unitBuild', 'dozerConstruct', 'playerUpgrade', …
  object: string | null; upgrade: string | null; specialPower: string | null; sciences: string[];
  weaponSlot: WeaponSlotNameV0 | null; options: string[];
  unmapped: UnmappedEntryV0[];
}
export interface ObjectCreationListEntryV0 { id: string; unmapped: UnmappedEntryV0[] }
export interface FactionEntryV0 {
  id: string; label: string | null; side: string; baseSide: string; playable: boolean;
  startMoney: number; startingBuilding: string | null; startingUnits: string[]; intrinsicSciences: string[];
  unmapped: UnmappedEntryV0[];
}

/** zh-skin/unmapped.json: presentation data still in source form, keyed by the ruleset entry it belongs to.
 *  Sorted by kind, then id. */
export interface SkinUnmappedFileV0 { schema: 'gen.skin-unmapped/0'; entries: { kind: RulesKindV0; id: string; entries: UnmappedEntryV0[] }[] }

/** zh-rules/provenance.json. Engine code never reads it. Sorted by kind, then id. */
export interface ProvenanceFileV0 { schema: 'gen.provenance/0'; entries: ProvenanceEntryV0[] }
export interface ProvenanceEntryV0 {
  kind: RulesKindV0; id: string; file: string; line: number; endLine: number;
  copiedFrom: string | null;                      // 'DefaultThingTemplate', a reskin parent, 'DefaultUpgrade', 'builtin'
  redefinedAt: { file: string; line: number }[];
  components: { key: string; file: string; line: number; sourceType: string }[];
}

/** <out>/rules-report.json, beside import-report.json. */
export type DispositionV0 = 'native' | 'unmapped' | 'skin' | 'superseded';
export interface RulesReportV0 {
  schema: 'gen.rules-report/0';
  generator: { name: string; version: string };
  totals: Record<string, number>;                 // entries per kind, propertiesTotal, properties<Disposition>, propertiesUnaccounted, refsUnresolved, moduleTypesWithoutRow, unknownKeys
  byStore: { store: string; total: number; native: number; unmapped: number; skin: number; superseded: number }[];
  unaccounted: { file: string; line: number; key: string }[];
  unresolvedRefs: { kind: RulesKindV0; id: string; field: string; target: string }[];
  diagnostics: { severity: string; code: string; message: string }[];
}
```

### 5.2 `@threat-command/importer/src/rules/contracts.ts`

```ts
import type { CsfTable, IniBlock, IniField, Vfs } from '@threat-command/formats';
import type { RulesKindV0, RulesFileV0, UnmappedEntryV0, SkinUnmappedFileV0, ProvenanceFileV0, RulesReportV0, DispositionV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';

// ── module map (WP-C owns the table) ─────────────────────────────────────────────
export type ModuleSlot = 'behavior' | 'body' | 'draw' | 'clientUpdate';
export type ModuleInterface = 'update' | 'die' | 'damage' | 'create' | 'collide' | 'body' | 'contain'
  | 'upgrade' | 'specialPower' | 'destroy' | 'draw' | 'clientUpdate';
export interface ModuleMapRow {
  zh: string;                          // EA module name, case-sensitive ('SlowDeathBehavior')
  slot: ModuleSlot;
  interfaces: readonly ModuleInterface[];   // EA getInterfaceMask(), resolved through the class hierarchy
  isAi: boolean;                       // EA isAiModuleData()
  type: string;                        // engine component type: 'family' or 'family.variant'
  domain: 'rules' | 'skin';
  status: 'unported' | 'partial' | 'native';   // v0: body.* partial, everything else unported
  effort: 'S' | 'M' | 'L' | 'XL';      // from EA LOC: ≤150, ≤400, ≤900, >900
  eaLoc: number; source: string;       // EA .cpp, relative to GeneralsMD/Code
  cards: readonly string[];            // docs/units card stems that rely on this component
}
export declare const MODULE_MAP: readonly ModuleMapRow[];
export declare function moduleRow(zh: string): ModuleMapRow | undefined;
export type ModuleLookup = (zh: string) => ModuleMapRow | undefined;

// ── resolved source (WP-A) ───────────────────────────────────────────────────────
export type EntryKind = 'object' | 'weapon' | 'armor' | 'locomotor' | 'upgrade' | 'science' | 'specialPower'
  | 'commandSet' | 'command' | 'objectCreationList' | 'faction';
export declare const FILE_OF_KIND: { readonly [K in EntryKind]: RulesKindV0 };
export interface Sourced<T> { node: T; file: string }        // IniField/IniBlock carry their own line numbers
export interface PropertyRef { file: string; line: number; key: string; store: string }
export interface ResolvedModule { slot: ModuleSlot; zh: string; tag: string; block: Sourced<IniBlock>; inherited: boolean }
export interface ResolvedEntry {
  kind: EntryKind;
  name: string;                         // as defined (case kept); the id is 'zh.' + name
  source: { file: string; line: number; endLine: number };
  copiedFrom: string | null;
  redefinedAt: { file: string; line: number }[];
  builtin: boolean;                     // Upgrade_Veterancy_*: created in code, no source block
  /** Effective top-level fields in effect order: last-wins keys keep their winning occurrence only;
   *  sequence keys (KindOf, WeaponBonus, Armor …) keep every occurrence; keyed keys (Locomotor) keep the winner per key. */
  fields: readonly Sourced<IniField>[];
  /** Effective nested non-module blocks in order (WeaponSet, ArmorSet, Prerequisites, UnitSpecificSounds, OCL nuggets …). */
  blocks: readonly Sourced<IniBlock>[];
  /** Objects: effective modules after copy-clearing, in EA module order. Other kinds: []. */
  modules: readonly ResolvedModule[];
}
export interface RulesSource {
  entries: readonly ResolvedEntry[];    // sorted by kind (EntryKind order above), then name (UTF-16)
  properties: readonly PropertyRef[];   // every field line inside every loaded rules block, once
  superseded: readonly PropertyRef[];   // lines the game overrides or clears for at least one entry: last-wins losers,
                                        // copied modules and sets an entry clears, definitions a later one replaces
  diagnostics: Diagnostic[];
}
export declare function loadRulesSource(vfs: Vfs, modules: ModuleLookup): Promise<RulesSource>;

// ── property ledger and cursors (WP-A) ──────────────────────────────────────────
export interface PropertyLedger {
  mark(file: string, line: number, d: DispositionV0): void;   // any number of times, from any entry
  summary(source: RulesSource): { total: number; by: Record<DispositionV0, number>; unaccounted: PropertyRef[] };
}
export declare function createLedger(): PropertyLedger;
export interface BlockCursor {
  /** last effective field with this key (case-insensitive); marks it native */
  take(key: string): IniField | undefined;
  /** every effective field with this key, in order; marks them native */
  takeAll(key: string): IniField[];
  /** child blocks of this type, as cursors; marks nothing until their own take/rest */
  blocks(type: string): BlockCursor[];
  readonly header: readonly string[];   // block type and args
  /** every field and child block not yet taken, verbatim, split by domain; marks them unmapped / skin */
  rest(domain: (keyOrBlockType: string, isBlock: boolean) => 'rules' | 'skin'): { rules: UnmappedEntryV0[]; skin: UnmappedEntryV0[] };
}
export interface EntryCursor extends BlockCursor {
  readonly entry: ResolvedEntry;
  /** verbatim module minus `taken` keys, marked unmapped (rules) or skin by the module's domain */
  module(m: ResolvedModule, takenKeys: readonly string[]): { taken: IniField[]; unmapped: UnmappedEntryV0[] };
}
export declare function createCursor(entry: ResolvedEntry, ledger: PropertyLedger): EntryCursor;

// ── mappers (WP-B) ───────────────────────────────────────────────────────────────
export interface IdIndex { has(kind: EntryKind, name: string): boolean; caseInsensitive(kind: EntryKind, name: string): string | undefined }
export interface MapContext { text: CsfTable | null; ids: IdIndex; modules: ModuleLookup; diag(d: Diagnostic): void; unresolved(field: string, target: string): void }
export interface Mapped { entry: { id: string }; skin: UnmappedEntryV0[] }
export type Mapper = (cur: EntryCursor, ctx: MapContext) => Mapped;
export declare const MAPPERS: { readonly [K in EntryKind]: Mapper };
/** Per store: every key / block type EA's parse table accepts → where it goes (section 6.5). */
export type KeyDomain = 'native' | 'rules' | 'skin';
export declare const DOMAINS: { readonly [K in EntryKind]: { readonly keys: Readonly<Record<string, KeyDomain>>; readonly blocks: Readonly<Record<string, KeyDomain>> } };

// ── assembly (WP-A) ──────────────────────────────────────────────────────────────
export interface RulesetBuild {
  files: ReadonlyMap<RulesKindV0, RulesFileV0>;
  skinUnmapped: SkinUnmappedFileV0; provenance: ProvenanceFileV0; report: RulesReportV0;
}
export declare function buildRuleset(source: RulesSource, opts: { text: CsfTable | null; modules: ModuleLookup; mappers?: typeof MAPPERS; generator: { name: string; version: string } }): RulesetBuild;

// ── inventory (WP-C) ─────────────────────────────────────────────────────────────
export interface InventoryRow { zh: string; slot: ModuleSlot; declarations: number; objects: string[]; effectiveObjects: number; reachable: { allPlayable: number; usaChina: number }; row: ModuleMapRow | undefined }
export interface Inventory { fingerprint: string; totals: Record<string, number>; rows: InventoryRow[]; fieldKeys: { store: string; key: string; count: number; domain: KeyDomain | 'unknown' }[]; missingRows: string[] }
export declare function collectInventory(source: RulesSource, modules: ModuleLookup, fingerprint: string): Inventory;
export declare function renderInventory(inv: Inventory, modules: readonly ModuleMapRow[]): { markdown: string; json: string };
```

P0 ships these as declarations plus stub implementations that throw `not implemented`, `MODULE_MAP = []`, and `MAPPERS` entries that throw. Typecheck stays green throughout.

---

## 6. Design details

### 6.1 Module map and `threat-command inventory`

- **`MODULE_MAP`** (`rules/moduleMap.ts`, WP-C) is the only place module names meet engine names. One row per EA-registered module (223). Seeds: the proposed table in the probe doc section 6 (engine type names, families, domain, EA LOC, effort, card flags) and the interface masks derived from EA headers.
- **Naming rules** (enforced by test): engine types match `^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)?$`; contain none of `W3D`, `OCL`, `AI` capitalised, `Behavior`, `Update`, `Module`; families merge only these hierarchies: `body`, `ai`, `container`, `slowDeath`, `death`, `productionExit`, `dock`, `crate`, `infiltrate`, `power`, `upgrade`, `onCreate`, `fireWeapon`, `presentation` (skin), `renderer` (skin), `clientFx` (skin). Everything else is one to one.
- **Interface masks** are copied into the rows once, from the EA headers, by `scripts/check-module-map.mjs --write-suggestions` (C). The same script, run without the flag, re-derives the registered set, masks and LOC from `.ref` and diffs them against `MODULE_MAP` (exit 1 on drift). It is skipped with a message when `.ref` is absent, so CI never needs EA source.
- **`threat-command inventory --data <zh> [--base] [--profile stock|installed] [--archives] [--language] --out <dir>`** writes `<dir>/behaviour-inventory.md` and `.json`. Exit 0 when every module type in the data has a row, 1 otherwise (missing types listed), 2 for usage or I/O errors. Root script: `"inventory": "tsx packages/importer/src/cli.ts inventory --data \"$GEN_ZH_DATA\" --out docs/plans"`.
- **Inventory content** (deterministic: sorted, no timestamps, no paths; numbers with `Number#toString`; thousands not separated): header with generator version, profile and a data fingerprint (first 16 hex of SHA-256 over the loaded INI bytes in load order); totals (section 3.1 rows); one table row per module type: slot, ZH type, declarations, objects declaring, objects effective (after default copy and reskins), reachable (all playable, USA+China), engine type, family, domain, status, effort, design cards, up to 8 example objects; a family summary with summed agent-days (S 0.5, M 1, L 2, XL 5); the 18 unused registered types; a "design-card dependencies" section; field-key tables per store with their counts and their `DOMAINS` classification (`native`/`rules`/`skin`, or `unknown`, which must not occur). The JSON carries the full object list per type.
- **Reachability** (`inventory/reach.ts`): closure from PlayerTemplates over any token naming an entry of any kind, plus reskin parents (probe doc section 3). It is a sizing heuristic and is labelled as one.
- **Design-card flags** (`cards`): `spawn` (SpawnBehavior), `slaved` (SlavedUpdate), `ai.basic`, `body.active`, `upgrade.maxHealth` (Drone Plating = MaxHealthUpgrade, as USA Drone Armor [verified]), `production`, `productionExit.default`, from `docs/units/drone-operator.md`. Core systems it relies on (weapons, locomotors) are listed in the same section from a small constant. The section repeats the architecture rule: these are ported as general mechanisms (any spawner and spawn; spawn count and rebuild delay changeable by upgrade is a **new capability** to spec, not a Zero Hour field).

### 6.2 Loading and resolution (WP-A)

**Order** (`iniOrder.ts`), mirroring `GameEngine::init` [verified lines 422–507]: `Default/Science`, `Science`, `Default/PlayerTemplate`, `PlayerTemplate`, `Weapon`, `Default/ObjectCreationList`, `ObjectCreationList`, `Locomotor`, `Default/SpecialPower`, `SpecialPower`, `Armor`, `Default/Object`, `Object/*` (M1 directory order), `Default/Upgrade`, `Upgrade`, `Default/Crate`, `Crate`, then `CommandSet` and `CommandButton` [unverified position; they are loaded by the control bar, which does not affect resolution]. Only blocks of the eleven store types are kept; `CrateData` blocks in `Crate.ini` are left to a later milestone and counted as out-of-scope blocks in the report.

**Objects** (`resolveObjects.ts`, `moduleOps.ts`): replay section 3.2 as a small state machine over each block's entries in order.

```
state = copy(DefaultThingTemplate state) | copy(resolved parent)    // every module/set/field flagged copied
for entry in own entries (reskin: only the reskin field table; others → diagnostic 'reskin-field-ignored'):
  Behavior/Body/Draw/ClientUpdate → mask = row.interfaces (unknown type → error 'module-without-row', module kept as unmapped)
       clearCopied(mask, type)      // inheritable / overrideable rules, KindOf and IsTrainable as parsed so far
       if row.isAi: drop existing AI module
       append { slot, zh, tag, block, inherited:false }
  InheritableModule/OverrideableByLikeKind/AddModule { modules } → same, with the flag; Remove/ReplaceModule <tag> → by tag (missing tag → error)
  WeaponSet/ArmorSet → if sets copied: clear; append
  Prerequisites, UnitSpecificSounds, UnitSpecificFX → append (sounds/FX merge by key, last wins)
  field → merge rule (mergeRules.ts): last-wins | sequence | keyed-by-first-token
```

`mergeRules.ts` is a table per store, derived from the EA parse function of each key (accumulating or modifying parsers are `sequence`, `Locomotor` is keyed, everything else last-wins). Losers of last-wins go to `superseded`. Unknown keys are kept (last-wins) with an `unknown-key` warning; stock must have none.

**Other stores** (`stores.ts`): default-template copy for Upgrade and SpecialPower; redefinition per section 3.3 (Upgrade overlays, OCL and Armor replace; other kinds: later definition replaces, warning). Built-in veterancy upgrades are synthesized as `builtin: true` entries named `Upgrade_Veterancy_VETERAN`, `_ELITE`, `_HEROIC`. `DefaultThingTemplate`, `DefaultUpgrade` and `DefaultSpecialPower` are **not** entries (Q6); their lines are accounted through the entries that copy them.

**Existing code.** `ini/objects.ts` keeps its API and also reads `Crate.ini` objects (after `Object/*`). `catalog/buildUnits.ts` takes KindOf through the BitFlags rule. Milestone 1's `fieldsOf` stays for draw-module resolution only.

### 6.3 Native fields v0 (WP-B mappers)

Every native field is always present. Absent in the INI → the value the game would hold after load (constructor default, default-template copy, `validate()` fix-ups, sentinel resolution). Unit = the INI's unit.

| Kind | Engine field | INI source | Read as (§6.4) |
|---|---|---|---|
| object | `label` | DisplayName → CSF | string or null |
| | `faction`, `general` | Side → PlayerTemplate → BaseSide (M1 rule) | |
| | `category`, `kinds` | EditorSorting, KindOf (+/− rule) | names |
| | `cost.money`, `cost.refund` | BuildCost, RefundValue | int (`%d`) |
| | `cost.buildTimeSec` | BuildTime | real |
| | `buildable` | Buildable | Yes/Ignore_Prerequisites/No/Only_By_AI |
| | `prerequisites` | Prerequisites: `Object a b` → `{anyOfObjects}`, `Science s` → `{science}` | ids |
| | `buildVariations`, `commandSet` | BuildVariations, CommandSet | ids |
| | `vision.range`, `.shroudClearRange`, `.revealToAllRange` | VisionRange, ShroudClearingRange (−1 → VisionRange), ShroudRevealToAllRange | real |
| | `energy.production`, `.bonus` | EnergyProduction, EnergyBonus | int |
| | `transportSlots`, `crush.*` | TransportSlotCount, CrusherLevel, CrushableLevel | int |
| | `experience.value`, `.required`, `.trainable` | ExperienceValue, ExperienceRequired (4 ints), IsTrainable | |
| | `geometry.*` | Geometry, GeometryMajorRadius, GeometryMinorRadius, GeometryHeight, GeometryIsSmall | |
| | `armorSets[]` | ArmorSet: Conditions, Armor (DamageFX → skin) | |
| | `weaponSets[]` | WeaponSet: Conditions, `Weapon <SLOT> <name>`, ShareWeaponReloadTime, WeaponLockSharedAcrossSets (rest → set `unmapped`) | |
| | `locomotorSets[]` | `Locomotor = <SET> <loco>…` (None skipped) | |
| | `components[]` | every rules-domain module; `body.*` config = MaxHealth, InitialHealth | |
| weapon | `damage.*` | PrimaryDamage, PrimaryDamageRadius, SecondaryDamage, SecondaryDamageRadius, DamageType, DeathType | |
| | `range`, `minRange` | AttackRange, MinimumAttackRange | real |
| | `projectile`, `projectileSpeed` | ProjectileObject, WeaponSpeed | id; distance/s |
| | `delayBetweenShotsMs` | DelayBetweenShots (`n` or `Min:a Max:b`) | int ms |
| | `clipSize`, `clipReloadMs`, `autoReload` | ClipSize, ClipReloadTime, AutoReloadsClip | int; int ms; enum |
| | `preAttackDelayMs`, `preAttackType` | PreAttackDelay, PreAttackType | |
| | `radiusDamageAffects`, `targets`, `bonuses` | RadiusDamageAffects, Anti* (each sets or clears one bit), WeaponBonus | |
| armor | `damagePercent` | `Armor = TYPE N%`, in order, DEFAULT sets all | percent |
| locomotor | see `LocomotorEntryV0` | Surfaces, Speed(Damaged), MinSpeed, MinTurnSpeed, Acceleration(Damaged), Braking, Lift(Damaged), TurnRate(Damaged), PreferredHeight, Appearance, ZAxisBehavior | real |
| upgrade | `label`, `type`, `cost` | DisplayName, Type, BuildCost (int), BuildTime | |
| science | `label`, `prerequisites`, `purchaseCost`, `grantable` | DisplayName, PrerequisiteSciences, SciencePurchasePointCost, IsGrantable | |
| specialPower | `power`, `reloadMs`, `requiredScience`, `publicTimer`, `sharedSyncedTimer` | Enum, ReloadTime, RequiredScience, PublicTimer, SharedSyncedTimer | |
| commandSet | `slots` | `1`…`n = <button>` | |
| command | `action`, `object`, `upgrade`, `specialPower`, `sciences`, `weaponSlot`, `options` | Command, Object, Upgrade, SpecialPower, Science, WeaponSlot, Options | |
| faction | `label`, `side`, `baseSide`, `playable`, `startMoney`, `startingBuilding`, `startingUnits`, `intrinsicSciences` | DisplayName, Side, BaseSide, PlayableSide, StartMoney, StartingBuilding, StartingUnit0…, IntrinsicSciences | |

**Engine names.** Enum and flag values come from explicit tables in `map/names.ts` (copied from EA's name lists, with chosen engine names), never from a blind case rule, so the weapon flag `CRATEUPGRADE_ONE` and the armour flag `CRATE_UPGRADE_ONE` both become `crateUpgradeOne`, and `SET_NORMAL` becomes `normal`. An unknown value → warning plus the lower-camel fallback.

**References.** Native refs are `zh.<name as defined>`. Lookup is case-sensitive like EA; a case-insensitive-only match → warning `ref-case` and the defined spelling; no match → keep `zh.<token>`, warning, and an `unresolvedRefs` record. `None` → null or omitted. Ids are unique per kind; the four cross-kind collisions are legal (Q2).

### 6.4 Units of measure (decision D2)

- **Rule:** a native number is the INI token read exactly as EA's parser reads it, with no scaling. `parseReal`/velocity/acceleration/angle parsers → `Number(token)` after `%f` semantics (leading numeric prefix); `%d`/`%u` parsers → the leading integer (`250.0` → 250); percents → the number before `%`; `Yes`/`No` → boolean (anything else → error diagnostic, value from default).
- **Units in names:** `…Sec` (BuildTime), `…Ms` (EA ms durations), `…DegPerSec`, `…Percent`/`damagePercent`; distances, speeds (per second) and accelerations (per second²) carry no suffix and are documented in `ruleset.md`.
- **Exactness:** "matches the INI" means `===` between the native value and that reading. It is well defined and needs no tolerance.
- **Runtime conversion (informative, for Milestone 4, in `ruleset.md`):** ms → frames `ceil(ms × 3 / 100)` for EA's integer-duration parsers (equal to EA's float32 `ceilf(ms × 0.03f)` for 0–600,000 ms [verified]); real ms durations `ms × fround(0.03)`; build frames `trunc(fround(fround(sec) × 30))` to match EA's float32 truncation (decimal arithmetic is off by one frame for 2.3% of tenths [verified]); distance/s → per frame `÷ 30`; per s² `÷ 900`; deg/s → rad/frame `× π/180 ÷ 30`; percent → multiplier `÷ 100`.
- Alternatives rejected: seconds everywhere (needs decimal-shift conversion and still leaves float32 rounding to the sim); ticks (ties the ruleset to 30 Hz and makes overlays unreadable).

### 6.5 `unmapped` and domain routing

- Each store has a domain table (`map/domains.ts`) listing every key and block type EA's parse table accepts: `native` (consumed by the mapper), `rules` (rules-side `unmapped`) or `skin` (skin-side `unmapped`). Defaults: unknown key → `rules`.
- Skin-domain highlights: object Voice*/Sound*/SelectPortrait/ButtonImage/UpgradeCameo1–5/Shadow*/DisplayColor/Scale/InstanceScaleFuzziness/PlacementViewAngle/RadarPriority/OcclusionDelay, `UnitSpecificSounds`, `UnitSpecificFX`, ArmorSet `DamageFX`, all `Draw` and `ClientUpdate` modules and the `presentation` family behaviours (verbatim, even though M1 visual states read part of the draws: lossless now, thinner later; Q7); weapon FireFX, ProjectileDetonationFX, ProjectileExhaust and their Veterancy* forms, FireSound, FireSoundLoopTime, WeaponRecoil, LaserBoneName, ShowsAmmoPips, PlayFXWhenStealthed, SuspendFXDelay; upgrade ButtonImage, ResearchSound, UnitSpecificSound, AcademyClassify; command button art, labels, cursors and sounds; special-power sounds, cursor radius and academy class; faction art, music and medallions.
- Rules-side `unmapped` keeps only effective occurrences, in source order, as `UnmappedEntryV0` strings and blocks, so a later port re-reads them with EA semantics.

### 6.6 Property accounting (decision D4)

- `RulesSource.properties` lists every field line inside every loaded rules block once (`file:line`, key, store), including the default templates. The ledger records each line's dispositions across all entries: `native` when a cursor `take`s it, `unmapped`/`skin` when `rest`/`module` copies it, `superseded` when the resolver reports it as overridden.
- **Accounted** = at least one disposition. The report counts each line once under its best disposition (native > unmapped > skin > superseded) and lists every unaccounted line. Gate: `propertiesUnaccounted === 0`.
- What this catches: resolution that drops data (a reskin that loses its parent's weapon sets, a default module cleared wrongly, a block type nobody routes, a mapper that reads a field without the cursor). What it cannot catch: a wrong value in a native field (layer-1 tests do that) or a wrong merge rule that marks a real value superseded (mitigated: the report lists superseded counts by store and key, and the inventory shows them; stock should show only the 16 last-wins repeats of section 3.2 plus copied defaults that objects override).

### 6.7 Provenance, report, determinism

- `provenance.json`: per entry, file, line span, `copiedFrom`, redefinitions and per-component tag → source line and source module type (this is where ZH type names live for components).
- `rules-report.json` (section 5.1). The CLI prints its totals with the import totals. `threat-command import` exits 1 if `propertiesUnaccounted > 0` or any `module-without-row`, so the gate cannot pass silently.
- All rules JSON goes through `stableJson`; entries sorted by id; components in EA module order; sets in source order; `damagePercent` via `sortedRecord`.

---

## 7. Acceptance criteria (the gate)

1. `threat-command import --profile stock` on solar.io's install exits 0 and writes eleven `rules/*.json` files that pass `validateRulesFile` with entry counts: objects **2,114**, weapons 363, armors 53, locomotors 182, upgrades **84** (81 + 3 built-in), sciences 96, specialPowers 79, commandSets 472, commands 820, objectCreationLists 294, factions 15.
2. `rules-report.json`: `propertiesUnaccounted = 0`, `refsUnresolved = 0`, `moduleTypesWithoutRow = 0`, `unknownKeys = 0`, 0 error diagnostics; `propertiesTotal` equals the independently counted **235,658** field lines (the probe's 235,707 minus the 29 `CrateData` and 20 `Rank` lines, which are not loaded).
3. Layer-1 data tests pass for every entry: object money, refund, build time, vision, max/initial health per body; weapon damage, radii, ranges, delay, clip, clip reload, projectile speed; locomotor speeds, accelerations, turn rates; armour percent for all 38 types; upgrade cost and time. Each test asserts how many values it compared (objects with BuildCost ≥ 570, weapons with AttackRange ≥ 330, locomotors 182, armours 53 × 38).
4. `docs/plans/behaviour-inventory.md` regenerates byte-for-byte from code on the stock install, lists all 205 used types with declaration and object counts and an engine component each, and `MODULE_MAP` has 223 rows.
5. Two imports give the same tree hash (now including the rules files); every name-hygiene check passes (section 8.1).

---

## 8. Test strategy

Rules for every work package (as Milestone 1): synthetic fixtures built in code; each acceptance criterion has a named test that the coder has shown to fail by breaking the mechanism (report it); assert counts and non-emptiness; never write an expectation in terms of the constant it pins; run counts checked with `scripts/assert-test-count.mjs`.

### 8.1 Synthetic tests (CI)

- **Resolution (A, `tests/rules/source/`):** one test per rule in sections 3.2–3.3, each built from a few hand-written INI lines and a two-row synthetic module map: default body kept without own Body; own Body removes InactiveBody; a die-interface module removes DestroyDie but an update-only module does not; inheritable AutoHeal kept on a trainable object and removed on a non-trainable one when a mask overlaps; overrideable Stealth removed for the same type, for a STRUCTURE and for a non-candidate, kept for a VEHICLE; a second AI module replaces the first; own WeaponSet clears copied sets; a reskin keeps the parent's sets and replaces draws only when it declares one; Prerequisites append across two blocks; Locomotor keyed by set; KindOf `+X` modifies and a plain list replaces; last-wins loser appears in `superseded`; Add/Remove/ReplaceModule by tag (missing tag → error; replace with another type → error); reskin before parent → `reskin-order` error; `Crate.ini` objects loaded after `Object/*`; Upgrade redefinition overlays, OCL redefinition replaces, Armor redefinition replaces; DefaultUpgrade supplies Type PLAYER; built-in veterancy upgrades exist.
- **Ledger and cursor (A):** a document with 6 fields where a fake mapper takes 2 and routes 3 → the sixth is listed as unaccounted with its exact `file:line`; superseded lines are accounted; a line marked native by one entry and unmapped by another counts once as native.
- **Tokens and names (B):** `%d` reads `2000.5` as 2000 and rejects `abc`; `%f` reads `1.5x` as 1.5; percent `12.5%` → 12.5; Yes/No case-insensitive, `Maybe` → error; flag lists with `NONE`, `+`/`−`, mixed → error; every name table maps every EA name it lists, has unique engine names, and every engine name matches `^[a-z][a-zA-Z0-9]*$`.
- **Mappers (B, `tests/rules/map/`):** per kind, a hand-written block with every native key → exact expected entry (literal values typed in the test); defaults when absent (BuildTime 1 from the default copy, ShroudClearingRange −1 → VisionRange, SpeedDamaged absent → Speed, WINGS MinSpeed 0 → 0.01); `DelayBetweenShots = Min:100 Max:200`; armour `SMALL_ARMS 50%` then `DEFAULT 100%` → small arms 100 (EA order) and the reverse order → 50; unresolved ref → kept, warning, recorded; skin keys land in `skin`, never in the entry.
- **Name hygiene (B):** walk every native field of every synthetic entry: no string value matches `/^[A-Z0-9_]{2,}$/` or contains `_` unless it is an id (`zh.…`) or a component `key`; no key of a native object (outside `unmapped`) starts with an uppercase letter.
- **Schemas (B):** valid and invalid samples per shape; unsorted or duplicate ids rejected; `schemaSync.test.ts` covers the four new schema files.
- **Module map (C):** 223 unique `zh`; engine-type naming rule; families limited to the list in 6.1; every row has at least one interface, a valid effort and `eaLoc ≥ 0`; skin-domain rows are exactly the draw, client-update and `presentation` rows; card stems name existing files under `docs/units/` (read-only check).
- **Inventory (C):** a synthetic `RulesSource` (3 objects, 4 module types, one missing row) → rendered markdown equals a hand-written expected string; JSON equal; `missingRows = ['X']`; CLI exits 1 naming it; two renders identical.
- **Pipeline (A):** the synthetic install gains `Weapon.ini`, `Armor.ini`, `Locomotor.ini`, `Upgrade.ini`, `CommandSet.ini`, `CommandButton.ini` and a crate; two imports → identical tree hash; rules files validate; the report shows 0 unaccounted.

### 8.2 Real-data tests (`GEN_ZH_DATA`, local)

- `rules.real.test.ts` (C): criteria 1 and 2; every native ref resolves; every module type seen has a row; every object has exactly one `body.*` component; each of the 333 non-reskin objects without its own Body has `body.inactive`; the 18 unused registered types appear in no entry.
- `layer1.real.test.ts` (C): criterion 3 against an **independent oracle** (`realdata/oracle/iniOracle.ts`). The oracle re-reads the raw INI with `parseIni` only and applies just three hand-coded rules: last occurrence of a key in a block wins; an absent object key comes from the reskin parent, else from `DefaultThingTemplate`; armour lines apply in order with `DEFAULT` setting all. It shares no code with `rules/source` or `rules/map`, and its token reading is written with `parseInt`/`parseFloat` and its own `%` strip.
- `spotValues.ts` (C): at least 30 values typed by hand from reading the INI (Crusader, Paladin, Overlord, Ranger, Technical, Dozer and their weapons, locomotors and armours; three upgrades; one science; one special power), checked against both the ruleset and the oracle, so a misunderstanding they share still fails.
- `inventory.real.test.ts` (C): regenerate into a temp dir and compare with the committed `docs/plans/behaviour-inventory.{md,json}` (criterion 4).
- `ini.real.test.ts` (A): updated counts (2,114 things; 11 from `Crate.ini`; units.json gains the crates).

### 8.3 Mutations that must make named tests fail (report each)

| # | Mutation | Must fail |
|---|---|---|
| 1 | Weapon mapper reads MinimumAttackRange into `range` | layer1 weapon range, mapper test |
| 2 | Object cost takes the first BuildCost occurrence | last-wins resolution test, layer1 cost |
| 3 | Reskins resolve from DefaultThingTemplate instead of the parent | reskin resolution test, layer1 cost for reskins, spot values |
| 4 | Armour applies DEFAULT after specific lines | armour order test (both orders), layer1 armour |
| 5 | Remove the interface-mask clear | die/body clearing tests, real "exactly one body" check |
| 6 | Treat `OverrideableByLikeKind` as plain copied | stealth override tests |
| 7 | Drop ArmorSet `DamageFX` routing (`rest` not called on sets) | ledger unaccounted test, real criterion 2 |
| 8 | Convert locomotor Speed to per frame (÷30) | layer1 locomotor, spot values |
| 9 | Store weapon condition names via the blind case rule | name-table test (`crateUpgradeOne`), name hygiene |
| 10 | Delete one `MODULE_MAP` row | real coverage test (names the type), CLI exit 1 |
| 11 | Skip `Crate.ini` | crate load test, real object count 2,114 |
| 12 | Upgrade redefinition replaces instead of overlaying | stores test |

Equivalent mutants to state rather than count: `%d` truncation on stock (only `250.0`, equal either way; covered by the synthetic `2000.5` test); KindOf `+`/`−` (no stock `KindOf` uses it [verified]: the 7 objects that repeat `KindOf` use plain lists, so the second replaces the first; `+`/`−` appear 2,582 times inside modules, e.g. `DeathTypes = NONE +CRUSHED`, which stay verbatim in v0).

---

## 9. Work packages

Three coders after a short phase 0. File ownership is disjoint (section 4.2).

### Phase 0 — contracts (orchestrator or coder A, about half a day)

Files: `packages/packs/src/rules.ts` (section 5.1 exactly), `packages/packs/src/index.ts`, `packages/packs/src/validateRules.ts` (stubs: `validateRulesFile`, `validateSkinUnmapped`, `validateProvenance`, `validateRulesReport`), `packages/importer/src/rules/{contracts.ts,index.ts}` and stub files for every module in 4.2, `packages/importer/src/index.ts` (export `./rules`), root `package.json` (`inventory` script), ADRs in `docs/decisions.md` once section 12 is decided.

Done condition:
```bash
npm run typecheck && npx vitest run && node -e "import('@threat-command/packs').then(m=>process.exit(typeof m.validateRulesFile==='function'?0:1))"
```

### WP-A — Resolution, accounting, pipeline

**Goal:** EA-faithful `RulesSource`, the ledger and cursors, `buildRuleset`, and the pipeline writing every rules output.
**Provides:** `loadRulesSource`, `createLedger`, `createCursor`, `buildRuleset`, provenance and report builders; updated `importPacks`, `ini/objects.ts`, `buildUnits.ts`.
**Consumes:** P0 contracts; `MAPPERS` (B) and `MODULE_MAP` (C) at integration; until then tests inject fake mappers and a synthetic module map.

Acceptance criteria:
1. Every section 8.1 resolution rule has a named test that fails when the rule is removed (evidence per rule).
2. On solar.io's install, `loadRulesSource` gives the section 7 entry counts with 0 error diagnostics and lists 235,658 property lines (section 7, criterion 2).
3. The ledger test lists the exact unaccounted line; a real run with B's mappers shows 0 unaccounted.
4. Two synthetic imports give identical tree hashes; `threat-command import` exits 1 when unaccounted > 0 (test with a fake mapper that skips `rest`).

Done condition:
```bash
npm run typecheck && npx vitest run packages/importer/tests/rules/source packages/importer/tests/rules/ledger.test.ts packages/importer/tests/rules/cursor.test.ts packages/importer/tests/rules/buildRuleset.test.ts packages/importer/tests/pipeline --reporter=json --outputFile=.scratch/a.json && node scripts/assert-test-count.mjs .scratch/a.json 40 \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/ini.real.test.ts
```

### WP-B — Schema, validators, mappers, spec

**Goal:** the v0 boundary in `@threat-command/packs` and every mapper, with engine name tables and domain tables.
**Provides:** validators and JSON Schemas; `MAPPERS`; `docs/formats/ruleset.md` (one page: files, entry shapes, units table, runtime conversions from 6.4, reference and id rules, `unmapped` encoding); `pack.md` layout update.
**Consumes:** P0 contracts; builds `ResolvedEntry` fixtures with its own test helper (no inheritance needed).

Acceptance criteria:
1. Every native field in section 6.3 has a mapper test with a literal expected value, and each default rule has a test.
2. Name tables cover every value EA's name lists define for the enums used natively; name-hygiene test passes and fails under mutation 9.
3. Every stock key of every store (probe doc sections 2 and 4) has a domain-table row; a real run reports `unknownKeys = 0`.
4. Validators reject each invalid sample and accept every file the synthetic import writes; `schemaSync` covers the new schemas.

Done condition:
```bash
npm run typecheck && npx vitest run packages/packs/tests packages/importer/tests/rules/map --reporter=json --outputFile=.scratch/b.json && node scripts/assert-test-count.mjs .scratch/b.json 45
```

### WP-C — Module map, inventory, fidelity tests

**Goal:** `MODULE_MAP`, `threat-command inventory`, the committed inventory, and the real-data gate tests.
**Provides:** `MODULE_MAP`, `moduleRow`, `collectInventory`, `renderInventory`, CLI `inventory`, `scripts/check-module-map.mjs`, real-data tests, `docs/plans/behaviour-inventory.{md,json}`.
**Consumes:** P0 contracts; synthetic `RulesSource` fixtures in phase 1; A + B merged for the real-data tests and the committed doc (phase 2).

Acceptance criteria:
1. 223 rows; interface masks and LOC match `.ref` (`node scripts/check-module-map.mjs` exits 0 on crichton).
2. Synthetic inventory snapshot test and CLI exit-code tests pass and fail under mutation 10.
3. Phase 2: criteria 1–4 of section 7 pass on solar.io's install; the oracle and spot-value tests fail under mutations 1–4 and 8.

Done condition:
```bash
npm run typecheck && node scripts/check-module-map.mjs && npx vitest run packages/importer/tests/rules/moduleMap.test.ts packages/importer/tests/rules/inventory.test.ts packages/importer/tests/pipeline/cli.test.ts --reporter=json --outputFile=.scratch/c.json && node scripts/assert-test-count.mjs .scratch/c.json 20
# phase 2:
GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata && npm run inventory && git diff --exit-code docs/plans/behaviour-inventory.md
```

### Order and parallelism

```
P0 ──┬─> WP-A (resolution, ledger, pipeline with fake mappers) ──┐
     ├─> WP-B (schemas, validators, mappers, ruleset.md) ────────┼─> integration: A wires MAPPERS + MODULE_MAP ─> WP-C phase 2 (real gate, commit inventory)
     └─> WP-C phase 1 (module map, inventory on synthetic data) ─┘
```

All three run in parallel after P0. Merge B first (A's pipeline validates with B's validators), then A, then C phase 2. With two coders: B and C merge into one package after B's validators land (module map and inventory are mostly table work). Estimated: P0 0.5 day, A 3–4 days, B 3–4 days, C 3 days, integration 1 day [unverified].

Rollback: each package reverts as one merge. The rules outputs are new files; `units.json` and visual states change only by gaining the 11 crates.

---

## 10. Effort sizing for later milestones (the "sizes the project" deliverable)

Method: one engine component per module type, grouped into the families of section 6.1 (probe doc section 6 lists all 223). Effort per type from EA source size: S ≤ 150 LOC (0.5 agent-day), M ≤ 400 (1), L ≤ 900 (2), XL > 900 (5), each including the one-page behaviour spec with test vectors that the architecture requires. About half of EA's lines are behaviour (the rest comments, blank lines and save/load). An agent-day is one coding agent's productive day; calibrate after the first ten components in Milestone 4 and rescale.

| Family | Domain | Types used | Declarations | USA+China types | EA LOC | Agent-days (all / USA+China) |
|---|---|--:|--:|--:|--:|---|
| `ai` (basic, jet, missile, transport, chinook, dozer, worker, supplyTruck, …) | rules | 15 | 722 | 12 | 20,657 | 51.5 / 39.5 |
| `container` (garrison, transport, heal, helix, overlord, parachute, …) | rules | 10 | 346 | 7 | 6,238 | 19.5 / 14.5 |
| `upgrade` (armorSet, weaponSet, commandSet, maxHealth, …) | rules | 18 | 929 | 15 | 2,512 | 11 / 9 |
| `body` | rules | 7 | 1,547 | 6 | 2,532 | 9.5 / 8.5 |
| `death` (destroy, spawn, dropCrate, instant, fireWeapon, …) | rules | 12 | 2,047 | 8 | 2,110 | 9.5 / 6.5 |
| `slowDeath` | rules | 5 | 1,580 | 4 | 2,397 | 8 / 7 |
| `power`, `onCreate`, `productionExit`, `dock`, `crate`, `infiltrate`, `fireWeapon` | rules | 39 | 752 | 19 | 8,177 | 35 / 15 |
| 76 one-to-one components (physics, production, spawn, stealth, specialAbility, slaved, …) | rules | 71 | 3,377 | 49 | 37,234 | 137 / 97 |
| **Rules modules** | | **177** | 11,300 | **120** | | **≈ 281 / ≈ 197** |
| `renderer`, `presentation`, `clientFx` | skin | 28 | 4,765 | 15 | 12,138 | 36.5 / 24 (model renderer exists since M1) |
| Engine core: pathfinding (11.1k LOC), AI state machine (7.5k), weapons and weapon sets (4.7k), locomotion (2.8k), OCL (1.6k), armour and damage, player economy and sciences | rules | — | — | — | ≈ 28k | ≈ 45 [unverified] |

Reading the numbers:

- **USA vs China (Milestones 4–6)** needs about 120 rules module types and the core: **≈ 240 agent-days** at the assumed rate, about two-thirds of the full set. A single base faction (USA) reaches 104 non-draw types, so faction scope is a weaker lever than expected: the shared components (bodies, death, physics, AI, production, upgrades) dominate.
- **Usage is concentrated:** 40 types cover 86% of object–module uses, so a playable slice comes early; the long tail is one-off mechanics (Particle Cannon, Spectre gunship, battle planner, bridges, railroads).
- **Biggest single risks to the estimate:** `ai.*` (20k LOC across 15 types, plus the 7.5k-line state machine and 11k-line pathfinder), `container.garrison` (2k), `specialAbility` (2k), `production` (1.4k) and `stealth` (1.2k).
- **Suggested split:** Milestone 4 (sim core) = body, physics, ai.basic/jet/missile, death, slowDeath, lifetime, deletion, heightDie, squish, flammable, poisoned, dumbProjectile, weapons, armour, locomotion, pathfinding (≈ 70 days); Milestone 5 (economy) = production, productionExit, dock, ai.dozer/worker/supplyTruck, onCreate, powerPlant, upgrade.*, container.transport/garrison (≈ 60 days); Milestone 6 (vs AI) = the remaining USA+China types and special powers (≈ 110 days), plus the AI player (below).
- **Not in the module count:** the skirmish AI opponent (`AIData.ini`, skirmish scripts, `AIPlayer`/`AISkirmishPlayer` C++), map scripting, the player/economy layer and the UI command bar. The AI player alone is plausibly another 20–40 agent-days [unverified]; size it in the Milestone 6 plan.
- **Design-card dependencies (Drone Operator):** `spawn` (XL, 1.2k LOC, used by 35 objects, only 2 in USA+China), `slaved` (L), `ai.basic`, `body.active`, `upgrade.maxHealth`, `production`, `productionExit.default`, plus weapons and locomotion. Port `spawn` and `slaved` as general mechanisms and spec the new capability (count and rebuild delay changed by upgrade) in `docs/components/` when they are ported.

---

## 11. Risks and trade-offs

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Module clearing or inheritance subtly wrong (wrong component list per object) | Medium / high | Rule-per-test with mutations 5, 6; real "one body per object" and "no own Body → `body.inactive`" checks; masks re-derived from `.ref` by script |
| Interface masks mis-derived from the class hierarchy | Medium / medium | `check-module-map.mjs` resolves masks from headers independently of the hand table; diff must be empty |
| Wrong merge rule marks real data superseded (silent loss the ledger accepts) | Low / high | Merge table derived from EA parsers; superseded counts by store and key in the report and inventory; stock expectation listed (section 6.6) |
| Shared misunderstanding between mapper and oracle | Low / medium | Hand-typed spot values (≥ 30) |
| Output size: flattened entries repeat defaults and reskin copies (objects file tens of MB; skin unmapped larger because of draws) [unverified] | High / low | One-line field encoding; per-kind files; measure in A's real run; thin skin leftovers once visual states consume draws fully |
| ZH names leak into native fields | Medium / medium | Explicit name tables; name-hygiene test |
| Scope creep into sim semantics | Medium / medium | Native set limited to section 6.3; all other fields stay `unmapped` until their component is ported |
| Effort estimate off by 2× | High / medium | Stated as a heuristic; calibrate on the first ten Milestone 4 components; the inventory regenerates with status, so progress is measurable |
| Another session edits `docs/units` | Certain / low | Read-only use; card flags live in code |

**Alternatives considered:**
- *One big ruleset file vs files per kind vs one file per entry.* Per kind: typed validators, readable diffs, one load per kind. One file per entry (2,100+ files) helps lazy loading the engine does not need.
- *Component data as typed configs now vs verbatim `unmapped` per component.* Verbatim keeps M2 bounded and lossless; configs arrive with each port, and the inventory tracks `status`.
- *Presentation leftovers in rules `unmapped` vs `zh-skin/unmapped.json`.* The skin file keeps principle 4 intact at the cost of one more file.
- *Units: INI units (chosen), uniform seconds, or ticks* (section 6.4).
- *Global ids vs per-kind ids.* Global would force renaming four stock names and break "id = namespace + source name".

---

## 12. Open questions and decisions (recommendations; orchestrator decides)

| # | Question | Recommendation |
|---|---|---|
| D1 / Q1 | Entry kinds in v0: objects, weapons, armours, locomotors, upgrades, plus sciences, special powers, command sets, commands, OCLs and factions? | **Yes, all eleven.** Build trees need command sets, commands and sciences; objects reference OCLs 1,000+ times and special powers often; natives stay minimal |
| D2 | Units: keep the INI's units, unit in the field name, no conversion at import | **Accept** (section 6.4) |
| D3 / Q2 | Ids unique per kind; four stock names collide across kinds | **Per kind.** References are typed by field; overlays (Milestone 7) carry `kind` |
| D4 | Property accounting by ledger with the four dispositions; `threat-command import` exits 1 on unaccounted lines | **Accept** |
| Q3 | Presentation leftovers go to `zh-skin/unmapped.json` | **Yes** (principle 4) |
| Q4 | Layer-1 natives only, plus build-tree fields; all module data verbatim except body health | **Yes** |
| Q5 | GameData, Rank, CrateData, DamageFX, FXList, ParticleSystem in M2? | **No.** GameData (veterancy, weapon bonus tables) arrives with Milestone 4; FX are skin work; Rank and CrateData with Milestone 5 |
| Q6 | Default templates as entries? | **No** for `DefaultThingTemplate`, `DefaultUpgrade`, `DefaultSpecialPower`; **yes** for the three built-in veterancy upgrades (`builtin: true`), since data references them |
| Q7 | Draw modules copied verbatim into skin `unmapped` though visual states read them | **Yes**, lossless now; thin later |
| Q8 | Commit the generated inventory (object names, counts, engine names; no INI values) | **Yes.** It is metadata, like the roster docs; solar.io may veto |
| Q9 | Implement `AddModule`/`RemoveModule`/`ReplaceModule` though stock never uses them | **Yes**, about 60 lines; maps' `map.ini` overrides will need them |
| Q10 | Engine names for 1:1 components derived from ZH names (`spectreGunship`) | **Accept** for v1; the architecture keeps the set close to Zero Hour |
| Q11 | Retire `units.json` in favour of `rules/objects.json`? | **Not in M2**; build both from the same resolved objects; revisit in Milestone 4 |
| Q12 | Interface masks committed in the table, re-checked against `.ref` by script | **Yes** |
| Q13 | Float32: v0 stores decimal INI values; frame-exact behaviour needs `Math.fround` in the sim | **Accept**, documented in `ruleset.md` for Milestone 4 |

Nothing here needs solar.io except an optional veto on Q8.

---

## 13. Architecture verdict

**Safe to start with caveats.** The data facts, load semantics and units are verified against EA source and the stock install, the contracts are exact, and the three packages own disjoint files. Caveats to settle in flight: the interface masks for all 223 rows (C's script, before A's real run), the `CommandSet`/`CommandButton` load position (does not affect resolution), the output size, and decisions D1–D4 and Q1–Q13 (each has a default that does not block coding).
