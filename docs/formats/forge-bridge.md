# Generals Forge bridge (`@threat-command/importer/forge`)

**Owner:** Milestone 7 WP-C · **Status:** implemented (mapping, reference index, clone rule, bundle). Code: `packages/importer/src/forge/{map,references,export}.ts`; tests: `packages/importer/tests/forge/` and `tests/realdata/forge.real.test.ts`.
**Plan:** `docs/plans/milestone-7.md` section 10 · **Decisions:** M7-D5, D6, S2 · **Format of the output:** `docs/formats/overlay.md`

Generals Forge is a separate production app (pilot) that edits Zero Hour unit data and exports a modified `.big`. The bridge turns one Forge profile into one engine overlay (`gen.overlay/1`), so a Forge
tuning session can be loaded in the game panel and applied to a live game. The Zero Hour knowledge (Forge attribute names, INI keys, source contexts) stays in `packages/importer/src/forge/` (principle 2); the
overlay it writes speaks engine paths only.

## How Forge gets the code

Forge cannot import TypeScript workspace packages from another repo. The bridge reaches it as a **vendored bundle**: `npm run build:forge-bridge` (`scripts/build-forge-bridge.mjs`, Vite library mode with the repo's pinned Vite, no new
dependency) writes `dist/forge-bridge/`:

| File | Content |
|---|---|
| `gen-forge-bridge.mjs` | one self-contained ES module: `@threat-command/importer/forge` with `@threat-command/packs` bundled in |
| `gen-forge-bridge.d.ts`, `gen-forge-bridge.d.mts`, `types/**` | declarations (`.d.mts` for a consumer that imports `gen-forge-bridge.mjs` by name), with `@threat-command/*` rewritten to relative paths so a consumer outside this repo type-checks; `types/` holds only the ~25 files the API reaches |
| `VERSION.json` | `{ bridgeVersion, engineCommit, sha256 (of the .mjs), overlaySchema: "gen.overlay/1", rulesSchemaMajor: 3 }` |

Forge commits the three under `vendor/gen-forge-bridge/` and its test checks the bundle's sha against `VERSION.json` (a hand edit fails it). `node scripts/build-forge-bridge.mjs --check` builds twice into a temp directory,
requires the same sha256, loads the bundle and requires the frozen API names, type-checks a consumer outside the repo against the declarations, and fails when `dist/forge-bridge/` exists and is stale or inconsistent.

## API (frozen by phase 0; `packages/importer/src/forge/types.ts`, `index.ts`)

```ts
interface ForgeChange { objectName; attribute; iniKey; context; value: string; defaultValue: string | null }
interface ForgeProfileInput { id; name; description?; changes: readonly ForgeChange[]; unset?: readonly { objectName; attribute }[] /* added by WP-C, optional */; exportedAt: string }
type RefUse = { via: 'weaponSet' | 'armorSet' | 'locomotorSet'; object: string; key: string; slot?: string } | { via: 'other'; from: string /* kind:id */; field: string }
interface ReferenceIndex { schema: 'gen.ref-index/0'; weapons: Record<string, RefUse[]>; armors: Record<string, RefUse[]>; locomotors: Record<string, RefUse[]> }
referenceIndexFromRuleset(rules: RulesDocs): ReferenceIndex                    // pure; the game panel uses it too
referenceIndexFromArchive(iniBig: Uint8Array): Promise<ReferenceIndex>         // the engine's rules import over one INIZH.big
forgeProfileToOverlay(profile: ForgeProfileInput, index: ReferenceIndex): { overlay: OverlayV1; report: { mapped; shared: string[]; cloned: string[]; skipped: { objectName; attribute; reason }[] } }
export { validateOverlay, OVERLAY_SCHEMA }     BRIDGE_VERSION: string    BRIDGE_RULES_SCHEMA_MAJOR: number
```

Rules of the contract: no clock and no randomness (`exportedAt` comes in, so the same input gives the same bytes); lists in `ReferenceIndex` are sorted; a change with no engine field is reported in `skipped`, never dropped; the overlay's
`targets` is `{ pack: "zh-rules", schema: "^3" }`, its `source` is `{ tool: "generals-forge", ref: <profile id>, exportedAt }`, its `id` is the profile name slugged to `[a-z0-9-]`.

## Input: what Forge gives

Forge stores `unit_attributes(unit_id, attribute, current_value, default_value, source_file, source_line, source_context)` and, per profile, `profile_changes(unit_id, attribute, original_value, value)`. `source_context` is one of
`object`, `body:<class>:<tag>`, `behavior:<class>:<tag>`, `locomotor:<name>:<SET_cond>`, `weapon:<name>:<SLOT>:Conditions=<expr>` (`Conditions=None` for none). Forge tracks one weapon per unit (the primary, preferably), and its `.big` export
clones weapons and locomotors as `<name>_MOD_<Object>`. (The architecture document's older wording "`modified_data` / `original_data`" is out of date: Forge dropped `modified_data` in its phase 19f.)

`ForgeProfileInput.unset` is the one field WP-C added (optional, additive, see "Derived fields"). Changes are in application order; **the last change to an (object, attribute) wins** (a profile may hold several edits of one value).

## The reference index

"Who uses this weapon, armour or locomotor" has **one** definition, `referenceIndexFromRuleset(rules)` (`forge/references.ts`), so the game panel and Forge decide clone-or-share against the same graph.

- A **set slot** of an object is a use: `weaponSet` `{object, key, slot}` for `weaponSets[key=K].weapons[slot=S].ref`, `armorSet` `{object, key}` for `armorSets[key=K].armor`, `locomotorSet` `{object, key}` for `locomotorSets[set=K].refs`. For a locomotor
  `slot` is also set: the **position** of the ref in that list, as decimal text (`"0"`, `"1"`), so an exporter can rebuild the list in order.
- **Everything else is an `other` use** and forces a clone: a string inside a component `config` or any other typed field (an object creation list's `fireWeapon` step, a death weapon, a `weapon` field) that is the id, and, because a module the engine has not
  ported yet keeps its fields verbatim in `unmapped`, **any token of an `unmapped` line or block header that spells the name**. The second rule is deliberately over-inclusive: a false `other` costs one extra clone, a missed one would patch a weapon some other
  mechanism still fires. On the stock ruleset 119 of the 363 weapons have an `other` use; 141 of the 218 weapons named in weapon sets have more than one user object (the Crusader gun has 7, the Tomahawk 5 and no `other` use); no armour or locomotor has an `other` use.
- Every id of the three kinds is a key (an unused one maps to `[]`), lists are sorted by `(via, object | from, key, slot | field)`, and the result is plain JSON.

`referenceIndexFromArchive(iniBig)` runs the engine's own rules import over **one `INIZH.big` with no base archives** (`loadRulesSource` over a one-archive VFS, then `buildRuleset` without text, scripts or model bones; dock geometry stays null and no reference depends
on it). **Verified** (`tests/realdata/forge.real.test.ts`): on the stock file it gives 2,114 objects, 363 weapons, 182 locomotors, 53 armours, 0 unresolved references, 0 errors, 0 unaccounted properties in about a second, and its index equals the index of the
full-install import (which has the text and the model bones) for every weapon, armour and locomotor. So the designed fallback (a reference scanner over the INI parser) is not needed and was not built. Forge's `source_files/INIZH.big` is byte-identical to
the install's `INIZH.big.stock.bak` (plan F16, checked by the same test when `GEN_FORGE_INIZH` names Forge's file).

## Mapping (`forge/map.ts`)

Values are INI units, which are the ruleset's units (decision M2-D2), and are read with the importer's own token scanners (`scanInt` is `%d`, `scanUnsigned` `%u`, `scanReal` `%f`; the whole text must be a number), so a Forge value reads exactly as the same text in an INI.
Enums go through the importer's name tables (`DAMAGE_TYPES`, `WEAPON_SET_CONDITIONS`, `LOCOMOTOR_SETS`, `WEAPON_SLOTS`), never a copy. Every row below has a literal test (`tests/forge/map.test.ts`).

| Forge attribute | Context | Engine kind · path | Note |
|---|---|---|---|
| `buildCost` | `object` | objects · `cost.money` | int; `"1500.0"` reads 1500 |
| `buildTime` | `object` | objects · `cost.buildTimeSec` | |
| `visionRange` | `object` | objects · `vision.range` | |
| `shroudClearingRange` | `object` | objects · `vision.shroudClearRange` | |
| `transportSlotCount` | `object` | objects · `transportSlots` | |
| `crushableLevel` | `object` | objects · `crush.crushableLevel` | |
| `powerOutput` | `object` | objects · `energy.production` | Forge's extractor does not produce this row today |
| `maxSimultaneousOfType` | `object` | objects · `maxSimultaneousOfType` and `maxSimultaneousBySuperweaponRule` | a number sets the count and clears the flag; `DeterminedBySuperweaponRestriction` sets count 0 and the flag; 0..65535 |
| `experienceValue`, `experienceRequired` | `object` | objects · `experience.value`, `experience.required` | **four tokens only**, see below |
| `maxHealth`, `initialHealth` | `body:<class>:<tag>` | objects · `components[key=<tag>].config.maxHealth` / `.initialHealth` | applies to new units (decision M7-D8) |
| `stealthDelay` | `behavior:StealthUpdate:<tag>` | objects · `components[key=<tag>].config.stealthDelayMs` | other classes are refused |
| `detectionRange` | `behavior:StealthDetectorUpdate:<tag>` | objects · `components[key=<tag>].config.detectionRange` | |
| `primaryDamage` | `weapon:<W>:<SLOT>:Conditions=<expr>` | weapons `zh.<W>` · `damage.primary` | clone rule |
| `primaryDamageRadius` | weapon | `damage.primaryRadius` | |
| `attackRange` | weapon | `range` | |
| `delayBetweenShots` | weapon | `delayBetweenShotsMs.min` **and** `.max` | one value is min = max; `Min:a Max:b` keeps both ends |
| `clipSize` | weapon | `clipSize` | |
| `clipReloadTime` | weapon | `clipReloadMs`, or `autoReloadWhenIdleMs` when `iniKey` is `AutoReloadWhenIdle` | |
| `weaponSpeed` | weapon | `projectileSpeed` | `iniKey` `LaserSpeed` is reported (no native field) |
| `damageType` | weapon | `damage.type` | through `DAMAGE_TYPES`; an unlisted name is reported |
| `scatterRadiusVsInfantry` | weapon | `scatter.vsInfantry` | Forge's extractor does not produce this row today |
| `speed`, `speedDamaged`, `turnRate`, `turnRateDamaged`, `acceleration`, `accelerationDamaged`, `braking`, `minTurnSpeed` | `locomotor:<L>:<SET_cond>` | locomotors `zh.<L>` · `speed`, `speedDamaged`, `turnRateDegPerSec`, `turnRateDamagedDegPerSec`, `acceleration`, `accelerationDamaged`, `braking`, `minTurnSpeed` | clone rule, mirrored |
| anything else (`neverHeal`, `alwaysHeal`, `supplyIncomeRate`, `powerRequirement`, `garrisonCapacity`, `superweaponCooldown`, `abilityCooldown`, `upgradeEffectiveness`, `armorModifiers`, `veterancyBonuses`, `volleySize`, `projectileCollidesWith`, `deathType`, `scanRate`) | | | **reported in `report.skipped` with `no engine field is mapped for <attribute> yet`** |

An attribute in a context its row does not accept (`speed` under `object`, `stealthDelay` in another behaviour class) is reported with the context. A value that is not a number (or not an integer where the field is one) is reported with the value.

`Conditions=<expr>`: `None` (or nothing) is the set key `""`; otherwise every token goes through `WEAPON_SET_CONDITIONS` (the importer's `fallbackName` for one the table lacks), sorted and joined by `+`, exactly as the weapon-set mapper builds the key. `SLOT` lower-cased
is the slot. `SET_NORMAL` is the locomotor set `normal` (`LOCOMOTOR_SETS`). Unlike Forge's `.big` export, which writes only the default weapon set and `SET_NORMAL`, the overlay supports every set the engine has.

### Experience: the storage shape (open question 1, decided)

Forge's extractor stores `experienceValue` as `Number(token)`, and the game's `ExperienceValue` is `parseIntList` with exactly **four** integers (one per veterancy level), so a stock value like `40 40 60 80` is NaN to Forge and **no row is ever stored**
(0 of 14,210 attribute rows in Forge's real database). The mapping therefore accepts the INI-native shape: **four whitespace-separated integers set the whole tuple** (`set experience.value [40,40,60,80]`). A **single number is reported, not guessed**: the game's own parser
rejects one token, so there is no valid reading, and spreading it over four levels would invent a veterancy curve. Nothing is lost when Forge starts storing the four tokens.

## The clone rule (`forge/export.ts`, decision M7-D6)

Forge's `.big` export gives every edited unit its own copy of a shared weapon or locomotor (`<name>_MOD_<Object>`). The overlay does the same, except where sharing is provably identical. A shared definition `X` is **patched in place** only when all of these hold:

1. nothing outside the object set slots references `X` (no `other` use in the index);
2. the (object, set key, slot) triples the profile changed are **exactly** the triples that hold `X` (for a locomotor: the (object, set) pairs);
3. every changed object got the same fields with the same values.

Otherwise each changed object gets `clone ov.<X>_MOD_<Object>`, the patches on the clone, and a `set` of **its own** slot (`weaponSets[key=K].weapons[slot=S].ref`; a locomotor's whole `locomotorSets[set=S].refs` list, every ref in place and the cloned ones swapped). Ops are always `set` with Forge's
absolute values. Clone ids are deterministic (`ov.` + name without `zh.` + `_MOD_` + object name), so the in-game panel, which uses the same ids, reuses a clone and two overlays that clone the same thing stack (`clone-reused`). One object that holds `X` in two sets and changed
both gets one clone and two ref sets.

Order in the document is canonical, whatever the order of the changes: direct object patches (by object, then table order), then weapon blocks (by weapon id; shared: the patches; cloned: per object `clone`, field patches, ref set), then locomotor blocks (the same, then the objects' list sets).

**Locomotors are mirrored.** Forge names one locomotor per unit (the primary of `Locomotor = SET_NORMAL A B`); a unit may hold several at that set (Colonel Burton: ground and cliff). The edit applies to **every** locomotor the object holds in that set, each decided by the rule above.
This differs on purpose from Forge's *current* `.big` planner, which edits the primary only (its mirroring was reverted because emitting the extra clones appeared to push Zero Hour past a locomotor table limit; the engine has no such limit). The mapping of the primary is identical.

**Reporting.** `mapped` counts Forge changes that became patches (a change counts once even when it becomes two patches); `shared` lists the ids patched in place; `cloned` lists the clone ids; `skipped` lists every other change with a reason (no row, wrong context, not a number,
a weapon the engine does not have, an object that does not hold the weapon in the set Forge names). `mapped + skipped.length` equals the number of distinct (object, attribute) changes: nothing disappears.

## Derived fields (`ForgeProfileInput.unset`)

The game derives a few fields when the INI omits them: `ShroudClearingRange` defaults to `VisionRange`, and a missing `SpeedDamaged` / `TurnRateDamaged` / `AccelerationDamaged` takes the undamaged value (`LocomotorTemplate::validate`). Forge's `.big` export writes only the key it edits, so the derived
field moves with it in the game. An overlay `set` does not re-run that derivation, so the exporter must say it: Forge has a `unit_attributes` row for a key **only when the INI has it**, so the Forge tooling lists, in `unset`, the dependents with no row for an edited unit; an edit of the base attribute
(`visionRange`, `speed`, `turnRate`, `acceleration`) whose dependent is listed and not edited itself also sets the dependent to the same value (a derived row is neither counted nor reported as a change). Without `unset` nothing follows. On the stock data 161 of 831 units with a vision row have
no shroud row, 19 of 537 with a speed row have no damaged-speed row. A mirrored sibling takes the primary's fields as they are (including a derived one).

## Known differences from Forge's `.big` (all deliberate or Forge-side)

- Locomotors are mirrored (above); the `.big` edits the primary only.
- Non-default weapon sets and locomotor sets other than `SET_NORMAL` are exported; the `.big` planner skips them (`unsupported-weapon-conditions`).
- A Forge row whose `source_line` is inherited from a parent object or the default template makes Forge's planner rewrite that parent line, which moves every object inheriting it; the overlay changes the edited object only.
- Attributes with no row yet (above) are reported, never written.

## Tests

`tests/forge/map.test.ts` (one literal test per row), `references.test.ts` (hand-built rulesets, and the synthetic one-archive INI fixture), `export.test.ts` (the clone rule and the document), `equivalence.test.ts` (Forge-style edits exported, applied with the engine's real `applyOverlays`, and compared per object with the same
edits written as INI the way Forge's planner writes them and imported by the engine's rules import; compared after following every weapon, armour and locomotor reference, so clone ids do not matter), `bundle.test.ts` (the vendored bundle). Real data (`GEN_ZH_DATA`): the index
oracle, the stock facts, an edit of every kind on every, every third and every seventh object (every edited value reads back and every other value of all 2,114 objects is unchanged), and the committed sample `content/overlays/m7-forge-sample.json`. With `GEN_FORGE_DB` (a **copy** of Forge's database) every real profile
exports a valid overlay; with `GEN_FORGE_REPO` too, three real profiles are compared against the INI that **Forge's own planner** writes (`buildExportPlanV2` + `executePlanV2`). The tests apply overlays with the engine's real `applyOverlays` and check them with the real `validateOverlay` (`tests/forge/resolve.ts` wraps both; the test-only reference applier and structural check are gone). Forge's `.big` planner edits every locomotor of the edited set as well since the Forge branch `feat/engine-overlay-export` (clone-or-share against its own reference table, a clone budget; Forge `docs/LOCOMOTOR_EXPORT.md`).
