# Tuning overlay `gen.overlay/1`

A small JSON patch on the `zh-rules` ruleset (Milestone 7, plan `docs/plans/milestone-7.md` sections 6-8; decisions M7-D1 to D4). It addresses an entry by kind and id, a field by engine path
and array items by key, with four ops: `set`, `add`, `mul` and `clone`. Overlays apply in two places and both use one function, `applyOverlays` in `@threat-command/packs`: at game start before
the content is compiled (the default; the game, the scenario runner and the CLI), and live through the `overlay.apply` command (`docs/components/live-content.md`). Principle 5: tuning never
edits base data; an overlay lives beside the packs. Principle 2: an overlay path never contains an INI name or a Zero Hour module name; ids (`zh.<name>`) and opaque component keys (`ModuleTag_02`) are
allowed, as in the ruleset.

**Where the code is.** Types, vocabulary, the path grammar and the `targets` ranges: `packages/packs/src/overlay.ts`, `overlayPath.ts`, `overlayTargets.ts` (real, with tests, frozen). Validator,
applier, trace and converter: `validateOverlay.ts`, `applyOverlay.ts`, `migrateOverlay.ts` (Milestone 7 WP-A). JSON Schema: `packages/packs/schemas/overlay.schema.json`, rendered from the vocabulary tables
by `renderOverlaySchema` (`validateOverlay.ts`) and checked byte for byte by `tests/overlay.validate.test.ts`; it covers the document, the patch shapes per op, the kinds and the source; path validity and per-field
value types need a ruleset and are `applyOverlays`'s. Everything is exported from `@threat-command/packs` and `@threat-command/packs/sim`. Tools: `npm run overlay -- validate <file>...` and
`npm run overlay -- explain <file>... [--packs <dir>] [--entry <id>]` (the trace table and the live classification on a converted pack); `npm run scenario -- <files> --overlay <file>` appends overlays to a scenario.

## Document

```json
{
  "schema": "gen.overlay/1",
  "id": "m7-gate",
  "label": "M7 gate: cheaper Crusader, longer Tomahawk",
  "description": "optional",
  "targets": { "pack": "zh-rules", "schema": "^3" },
  "madeAgainst": { "contentHash": "1a2b3c4d" },
  "source": { "tool": "game-panel", "ref": null, "exportedAt": "2026-10-19T21:00:00Z" },
  "patches": [
    { "op": "set",   "kind": "objects", "entry": "zh.AmericaTankCrusader", "path": "cost.money", "value": 675 },
    { "op": "mul",   "kind": "weapons", "entry": "zh.TomahawkMissileWeapon", "path": "range", "value": 1.15 },
    { "op": "clone", "kind": "weapons", "entry": "ov.CrusaderTankGun_MOD_AmericaTankCrusader", "from": "zh.CrusaderTankGun" },
    { "op": "set",   "kind": "weapons", "entry": "ov.CrusaderTankGun_MOD_AmericaTankCrusader", "path": "damage.primary", "value": 90 },
    { "op": "set",   "kind": "objects", "entry": "zh.AmericaTankCrusader", "path": "weaponSets[key=].weapons[slot=primary].ref", "value": "ov.CrusaderTankGun_MOD_AmericaTankCrusader" }
  ]
}
```

| Field | Rule |
|---|---|
| `schema` | `"gen.overlay/1"` |
| `id` | `^[a-z0-9][a-z0-9-]{0,63}$`; the file is `<id>.json` |
| `label` | non-empty string. `description` optional string |
| `targets.pack` | the ruleset pack id: `zh-rules`, or `fixture:<name>` for a synthetic ruleset (`mini`, `base`, `skirmish`). Any non-empty string is structurally valid; the loader decides whether it applies to the pack it has |
| `targets.schema` | a range over the ruleset schema integer ("Ranges" below) |
| `madeAgainst` | optional `{ contentHash }`: the compiled base it was made on. A mismatch is a warning (`base-changed`), never an error |
| `source` | optional `{ tool, ref, exportedAt }`: `tool` is `game-panel`, `generals-forge`, `mod-app` (the mod app, `docs/formats/modstate.md`) or `hand`; `ref` the Forge profile id or `null`; `exportedAt` an ISO 8601 string |
| `patches` | list, applied in order; may be empty (a no-op overlay is valid) |

Unknown keys are errors (`unknown-key`) at every level, as in every pack format. Writers use `stableJson` (2-space indent, keys in the order above, one trailing newline); the committed fixtures
are in that form and a test pins it. Overlays hold ids and the author's numbers, never EA data.

### Ranges (`targets.schema`)

A range over the integer of `gen.rules/N`. Accepted, and nothing else: `N`, `^N` (the same as `N`: integer schemas have no minor), `>=N`, `A - B` (spaces around the hyphen; `A <= B`, inclusive),
and unions of these joined by `||` (`2 || >=4`). Whitespace around a term is ignored; integers are decimal with no sign and no leading zero. `~`, `<`, `<=`, `>`, `=`, `x`-ranges, pre-release
tags and `2-3` without spaces are `bad-document` at `targets.schema`. `targetsMatch(range, major)` answers; `schemaMajorOf("gen.rules/3")` is `3`.

## Ops

| Op | Fields | Meaning |
|---|---|---|
| `set` | `kind, entry, path, value` | Replace the field. `value` must have the field's type (the `FIELDS` table of `validateRules.ts`, or the component descriptor for `config` paths). Integers must be integers. Enums must be listed values. A whole array or tuple may be set (`experience.value`, `locomotorSets[set=normal].refs`). Pins a value across re-imports |
| `add` | `kind, entry, path, value: number` | Number fields only: `field + value`. Survives a re-import |
| `mul` | `kind, entry, path, value: number` | Number fields only: `field * value`. Survives a re-import |
| `clone` | `kind, entry, from` | Allowed kinds `weapons`, `armors`, `locomotors`, `objects`. Copies the **current effective** entry `from` (after every earlier patch in the stack) under the new id `entry`, which must start with `ov.`. Later patches address the clone by its id. If `entry` already exists **and** was made by a clone of the same `from`, the clone is a no-op with the warning `clone-reused`, so two overlays that clone the same thing stack. Any other existing id is the error `clone-exists` |

A patch has exactly the keys of its op: `op, kind, entry, path, value` for `set`, `add` and `mul`; `op, kind, entry, from` for `clone`. Anything else is `unknown-key`.

**Integer fields** (`int` in `FIELDS`: `cost.money`, `clipSize`, every `*Ms`, `experience.*`) round half away from zero after `add` or `mul` (`905 * 1.1 = 995.5` gives `996`); the trace marks the step `rounded: true`.
`set` with a non-integer is `bad-value`.

**No `remove` op in v1.** Neither editor needs it: a reverted field is a patch the editor drops, and the clone rule only adds. Removing an array item (a weapon from a set, a component) would make an
entry's structure overlay-dependent, and every such change is restart-only anyway. `remove` is `bad-op` today and can come as `gen.overlay/2` when a unit pack needs it.

**Clone ids.** They are not ruleset-pack ids, so they use the overlay namespace `ov.`. The game panel and the Forge exporter both write `ov.<FromName>_MOD_<ObjectName>` (`<FromName>` is the source id
without its namespace; the constants are `OVERLAY_CLONE_PREFIX` and `OVERLAY_CLONE_INFIX`), the suffix Forge's `.big` export uses, so the same intent gives the same id from either editor. `ov.` ids may be
patched and referenced like any other.

## Paths

```
path     := step ('.' step)*
step     := name selector*
name     := [A-Za-z_][A-Za-z0-9_]*
selector := '[' key '=' value (',' key '=' value)* ']'
key      := name
value    := any characters; ']' ',' and '\' are escaped with '\'; may be empty
```

Implemented by `parsePath` / `formatPath` in `overlayPath.ts` (`formatPath(parsePath(p))` is `p` for canonical text; `selectorText` builds one selector). Inside a selector value the characters `.`, `[` and `=` are
plain. A path is rejected (`bad-path`, with the offset in the message) when it is empty, has a leading, trailing or doubled `.`, an empty or digit-led name, an unclosed selector, a key with no `=`, a repeated
key inside one selector, a backslash not followed by `]`, `,` or `\`, or anything after a selector that is not `.` or `[`.

- Paths use the engine field names of `docs/formats/ruleset.md`. Record maps use a plain step: `damagePercent.armorPiercing`.
- **Arrays are addressed by key, never by index.** `OVERLAY_ARRAY_KEYS` lists every array a path can descend into, with its key fields. The *pattern* of a path (`patternOf`) writes `[]` after each selector group;
  the table is written in patterns.

  | Kind | Array (pattern) | Key fields |
  |---|---|---|
  | objects | `weaponSets` | `key` |
  | objects | `weaponSets[].weapons` | `slot` |
  | objects | `armorSets` | `key` |
  | objects | `locomotorSets` | `set` |
  | objects | `components` | `key` |
  | objects | `components[].config.turrets` | `slot` |
  | weapons | `bonuses` | `condition`, `field` |
  | gameData | `weaponBonuses` | `condition`, `field` |
  | gameData | `ranks` | `level` |

  Any other array can only be the **end** of a path, with `set` (the whole list). A step into an array with a selector, where the array is not in the table, is `not-addressable`.
- A step with a selector names **all** of the array's key fields, each once, and no other, and carries one selector group; it must match exactly one item: `no-such-item` if none, `ambiguous-key` if more than
  one (a corrupt base). The key value of a set with no conditions is the empty string: `weaponSets[key=]`.
- `components[key=X].config.<field>` is checked against the descriptor of that component's `type` (`simComponentsV2` / `V3`). Configs of types without a descriptor (`unported`, `config: {}`) cannot be
  patched (`no-descriptor`).
- **Reference fields** whose target an overlay may change are listed in `OVERLAY_REF_FIELDS`: `weaponSets[].weapons[].ref` to `weapons`, `armorSets[].armor` to `armors`, `locomotorSets[].refs` (a list) to `locomotors`.
  After the stack is applied, every one of them in the touched objects must name an existing entry (`dangling-ref`).
- `id` (the entry's own, first step) and every `unmapped` field are never patchable (`immutable-field`; `isImmutablePath`).
- `kind` is one of the `gen.rules/3` kinds (`OVERLAY_KINDS`: `objects, weapons, armors, locomotors, upgrades, sciences, specialPowers, commandSets, commands, objectCreationLists, factions, gameData, crates, skirmishAi`).
  The `entry` of a `gameData` patch is the file's one entry id.

## Units

Overlays are written in **ruleset units**: the unit is in the field name, as the INI writes it (`Ms` milliseconds, `Sec` seconds, `Deg` degrees, `DegPerSec`, `Percent`, distance per second). `mul 0.5` on
`delayBetweenShotsMs.min` and `.max` doubles the rate of fire. `add 25` on `damagePercent.armorPiercing` adds 25 percentage points. The content compiler converts to ticks, radians and multipliers exactly as it
does for the base (`docs/components/content-units.md`). An overlay never contains sim units.

## Stacking and conflicts

- A **stack** is an ordered list. The base is the compiled pack's ruleset files; overlay 1's patches apply in file order, then overlay 2's, and so on. Each patch sees the result of everything before it.
- `set` then a later `mul` gives `set value * k` (`set 700` then `mul 1.1` is `770`; reversed, `700`). A later `set` replaces whatever came before. Nothing else is a conflict: stacking is sequential by definition.
- Inside one overlay, a second patch on the same `(kind, entry, path)` is the warning `repeated-path` and applies in order. The in-game panel never writes one.
- **The whole stack applies or nothing does.** Any error rejects the stack, so a game never runs on a half-applied preset. `applyOverlays` is copy-on-write and never mutates its base.
- `targets` is checked per overlay against the base's schema number. Out of range is `targets-mismatch`; the game loader then tries `migrateOverlay(doc, schemaMajor)` and shows "migrated from ^3" when
  it succeeds. In Milestone 7 the converter table `MOVED_PATHS` is empty: a schema bump that moves no touched path only widens `targets` (`docs/formats/ruleset.md`, "Schema policy").
  Milestone 6b (decision M6b-D4) takes the widening off the committed files: `applyOverlays` reads a `^3` overlay on a `gen.rules/4` ruleset directly (`readsForward(range, major)`, the `READ_FORWARD` table of `migrateOverlay.ts`, as if the range were `^3 || ^4`), because the 3 to 4 step moved no path an overlay can name. A `^2` overlay is still a `targets-mismatch`, and `^3` on a `gen.rules/5` ruleset is too until a step is listed.
- Duplicate overlay ids in one stack are `duplicate-overlay`.

## Issues

`OverlayIssue = { severity, code, overlay, patch, at?, kind?, entry?, path?, message }`.

| Field | Meaning |
|---|---|
| `severity` | `error` rejects the stack; `warning` never does |
| `code` | see below |
| `overlay` | the overlay id (`''` when the issue comes from `parsePath` or `parseTargetsRange`, which know no document; the caller fills it in) |
| `patch` | the patch index, or `null` for a document-level problem |
| `at` | the JSON path inside the overlay document of the offending value: `id`, `targets.schema`, `patches[2].op`. Absent when the whole document is at fault |
| `kind`, `entry` | the patch's |
| `path` | the patch's full field path **string as written**, never a JSON path |
| `message` | names the failing step, for example `weaponSets[key=upgraded]: no item with key "upgraded" (have "", "playerUpgrade")` |

Codes: `bad-document`, `bad-id`, `unknown-key`, `bad-op`, `bad-kind`, `bad-path`, `unknown-entry`, `unknown-field`, `no-such-item`, `ambiguous-key`, `not-addressable`, `no-descriptor`, `immutable-field`,
`bad-value`, `not-a-number`, `clone-exists`, `clone-kind`, `dangling-ref`, `invalid-result`, `targets-mismatch`, `duplicate-overlay`, `pack-mismatch`; warnings `repeated-path`, `base-changed`, `clone-reused`.

Validation has two levels. `validateOverlay(doc)` is structural and needs no ruleset (the panel's file open, Forge's export test, the dev store's PUT, the CLI). `applyOverlays(base, stack)` resolves paths
against the ruleset and returns errors.

### Structural level: `validateOverlay` (no ruleset)

Valid documents: every document and patch shown above, the committed fixtures (`content/overlays/m7-gate.json`, `packages/sim/tests/fixtures/overlays/*.json`) and the empty overlay
`{"schema":"gen.overlay/1","id":"empty","label":"Empty","targets":{"pack":"zh-rules","schema":"^3"},"patches":[]}`. Each row below is a document that is otherwise valid except for the one change
named; the expected issue's fields are literal (`overlay` is the document's id, `patch` the index, `-` absent).

| Change | code | patch | at | path |
|---|---|---|---|---|
| the document is `[]` (not an object) | `bad-document` | null | - | - |
| `"schema": "gen.overlay/2"` | `bad-document` | null | `schema` | - |
| `"id": "My Overlay"` | `bad-id` | null | `id` | - |
| `label` missing or `""` | `bad-document` | null | `label` | - |
| an extra top-level key `"color": 1` | `unknown-key` | null | `color` | - |
| `targets` missing | `bad-document` | null | `targets` | - |
| `"targets": {"pack": "zh-rules", "schema": "~3"}` | `bad-document` | null | `targets.schema` | - |
| `"patches": {}` | `bad-document` | null | `patches` | - |
| `patches[0]` is `7` | `bad-document` | 0 | `patches[0]` | - |
| `"op": "remove"` | `bad-op` | 0 | `patches[0].op` | the patch's |
| `"kind": "unit"` | `bad-kind` | 0 | `patches[0].kind` | the patch's |
| a patch key outside its op's keys (`"note": 1`, or `from` on a `set`) | `unknown-key` | 0 | `patches[0].note` | the patch's |
| `entry` missing or `""` | `bad-value` | 0 | `patches[0].entry` | the patch's |
| `set` without `value` | `bad-value` | 0 | `patches[0].value` | the patch's |
| `mul` with `"value": "1.1"` | `not-a-number` | 0 | `patches[0].value` | the patch's |
| `"path": "cost..money"` | `bad-path` | 0 | `patches[0].path` | `cost..money` |
| `path` missing from a `set` | `bad-path` | 0 | `patches[0].path` | - |
| a `clone` of `"kind": "upgrades"` | `clone-kind` | 0 | `patches[0].kind` | - |
| a `clone` without `from` | `bad-value` | 0 | `patches[0].from` | - |
| a `clone` whose `entry` does not start with `ov.` | `bad-value` | 0 | `patches[0].entry` | - |
| two patches on the same `(kind, entry, path)` (a warning; the document is still valid) | `repeated-path` (warning) | 1 | `patches[1].path` | the patch's |

### Resolution level: `applyOverlays` (against the stock ruleset)

The codes, the `patch` index and `at` are fixed; WP-A refines the messages. `<i>` is the index of the patch that fails.

| Cause | code | at |
|---|---|---|
| `entry` names no entry of the kind (`zh.NoSuch`), and is not an `ov.` id made earlier in the stack | `unknown-entry` | `patches[<i>].entry` |
| `cost.nope`: a step that is not a field of the entry | `unknown-field` | `patches[<i>].path` |
| `weaponSets[key=upgraded]` where the object has sets `""` and `playerUpgrade` | `no-such-item` | `patches[<i>].path` |
| a selector that matches two items (a corrupt base) | `ambiguous-key` | `patches[<i>].path` |
| `buildVariations[key=x]`, or a selector missing a key field, or naming an extra one | `not-addressable` | `patches[<i>].path` |
| `components[key=T].config.x` where the component is an `unported` type | `no-descriptor` | `patches[<i>].path` |
| `id`, or anything under `unmapped` | `immutable-field` | `patches[<i>].path` |
| a value of the wrong type, a non-integer for an integer field, an unlisted enum value | `bad-value` | `patches[<i>].value` |
| `add` or `mul` on a field that is not a number | `not-a-number` | `patches[<i>].path` |
| `clone` to an id that exists and is not a clone of the same `from` | `clone-exists` | `patches[<i>].entry` |
| `clone` whose `from` does not exist | `unknown-entry` | `patches[<i>].from` |
| after the stack, a reference field of a touched object names no entry (reported on the last patch that wrote it) | `dangling-ref` | `patches[<i>].value` |
| a patched entry fails `validateRulesFile` (reported on the last patch that touched it; the message carries the validator's path) | `invalid-result` | `patches[<i>].path` |
| `targets.schema` does not contain the base's schema number | `targets-mismatch` | `targets.schema` (`patch: null`) |
| two overlays in one stack with the same `id` | `duplicate-overlay` | `id` of the second (`patch: null`) |
| a stack started on a ruleset pack that is not the overlay's `targets.pack` (`overlayRuleset(input, stack, pack)`; the loader's check, not `applyOverlays`'s) | `pack-mismatch` | `targets.pack` (`patch: null`) |

## API (`@threat-command/packs`, also `@threat-command/packs/sim`)

```ts
validateOverlay(doc: unknown): OverlayIssue[]                                            // structural; [] when valid
applyOverlays(base: RulesDocs, stack: readonly OverlayV1[]): ApplyOverlaysResult         // { ok, rules, touched, trace, warnings } | { ok: false, errors }
migrateOverlay(doc: OverlayV1, toSchemaMajor: number): { doc, migrated } | { error }
stackHash(stack: readonly OverlayV1[]): string                                           // FNV-1a 32 of the canonical JSON, 8 hex digits
parsePath(path: string): PathStep[] | OverlayIssue          formatPath(steps): string      patternOf(steps): string
targetsMatch(range: string, schemaMajor: number): boolean | OverlayIssue                  // an issue when the range is malformed
```

`RulesDocs` is the ruleset files by kind as `rulesetFromFiles` reads them (`{ schema, entries }` each). `touched` maps each kind to the ids of changed and cloned entries.

### Trace

`OverlayTrace` is a map keyed `kind|entry|path` (`traceKey`) to `{ base, clonedFrom?, steps, result }`; `steps` are `{ overlay, patch, op, value, before, after, rounded? }` in stack order.
`base` is the value in the stack's base ruleset; for an `ov.` clone it is `undefined` and `clonedFrom` names the source. The same table is printed by `npm run overlay -- explain` and drawn by the
in-game panel, one function. Displayed values are in ruleset units with the unit from the field suffix.

`stackHash(stack)` is FNV-1a 32 over the UTF-8 bytes of the canonical JSON of the stack (object keys sorted, `undefined` members dropped, arrays in order), 8 lowercase hex digits; `[]` has one like any stack, and a
label or a `source` is part of the JSON. `Trace.before` of a key a record map did not have yet (`damagePercent.flame` on an armour without it) is `null`.

## How `applyOverlays` resolves a patch (WP-A details)

- **Types.** The entry is walked with a type cursor. Fields of the ruleset's own shapes are typed by the validator's `FIELDS` table (the table that renders the ruleset schemas), fields under
  `components[key=X].config` by the descriptor of that component's `type` (`simComponents*.ts`; the newest table that knows the type wins). `set` checks the value against the field's type
  (`bad-value` at `patches[i].value`); `add` and `mul` need a number field with a number in it (`not-a-number` at the path, also for a `null` or absent field).
- **Numbers.** The result of `add` / `mul` is cleaned of binary float noise to 12 significant digits (`350 * 1.15` is `402.49999999999994` in a double and `402.5` here), then, for an `int` field, rounded half away
  from zero (`905 * 1.1` gives `996`; the step is marked `rounded` when rounding changed the value). A result that is not finite, or an integer field's result that breaks its minimum, is `bad-value`.
- **Arrays.** A whole array is set with `set` and no selector (`experience.value`, `locomotorSets[set=normal].refs`); `add` / `mul` on it are `not-a-number`. A path that ends at an array item (`weaponSets[key=]`) is
  `not-addressable`, as is entering an array without a selector (`weaponSets.weapons`), a second selector group on a step, or a selector that does not name exactly the row's key fields. An item that two selectors
  could mean is `ambiguous-key`. The empty key `[key=]` is the set with no conditions, wherever it sits in the array.
- **Record maps** (`damagePercent.*`): `set` may create a key (the map is kept sorted, which the validator requires); `add` / `mul` on a key the map lacks are `not-a-number`.
- **Whole-entry checks run after the whole stack.** `dangling-ref` names a reference field of a touched object (`OVERLAY_REF_FIELDS`) that now names nothing, on the last patch that wrote that reference; a reference the
  base already had dangling is not the stack's fault. `invalid-result` runs `validateRulesFile` on a touched entry before and after and reports only what the stack introduced, so a partial fixture entry (the base was
  never complete) does not fail every patch; the message carries the validator's path.
- **Errors are collected.** A failing patch is skipped and the next one is still resolved, so one answer lists every problem (a later patch that depends on a failed `clone` reports `unknown-entry` as a consequence). The
  result is `{ ok: false, errors }` and nothing is applied.
- **Clones** are inserted in id order, so the result is a valid pack file. A clone made twice from the same source (two overlays that both write the clone for the same unit) is `clone-reused` and the later overlay's
  patches address the already modified clone; a clone onto an id that is anything else is `clone-exists`. The panel and Forge write `ov.<FromName>_MOD_<ObjectName>`, so the same intent gives the same id.
- **Targets.** `targets.schema` is checked against the schema number of the base files (`gen.rules/3` is 3); `targets.pack` is the loader's business (`applyOverlays` does not know the pack id): `overlayRuleset(input, stack, pack)` refuses an overlay whose `targets.pack` is not the `pack` the game plays (`SimSetup.rulesPack`: `zh-rules`, `u2050-rules`) with `pack-mismatch`, which keeps the mod apps' two games apart (`docs/plans/mod-app.md` 3.7). Without a `pack` nothing is checked. `migrateOverlay(doc,
  toSchemaMajor, moved = MOVED_PATHS)` returns the document unchanged when it already matches; otherwise it rewrites the paths a bump moved (`MOVED_PATHS` is empty in M7, so it only widens `targets` to `^<to>`) and
  returns `migrated: true`; a document that targets only later schemas is `targets-mismatch`.
- **`madeAgainst`** is not checked by `applyOverlays`, which does not know the content hash; `baseChangedWarnings(stack, contentHash)` in `@threat-command/sim` returns the `base-changed` warnings.

## Liveness

Which fields may change in a running game is the sim's registry (`packages/sim/src/content/liveFields.ts`, `docs/components/live-content.md`): `live`, `newObjects` (the body's `maxHealth` and `initialHealth`:
only units created afterwards) or `restart`. A pre-compile overlay may change anything the ruleset has. A live `overlay.apply` carrying a `restart` change is refused as a whole.

A live `overlay.apply` carries a **full stack over the stock ruleset**: `[]` is Vanilla also in a game that started with overlays (`SimSetup.overlays`, a scenario's `overlays`), and the changes are measured from where the
game started (the stock ruleset with the start overlays applied). A start stack applied again changes nothing.

## Files

Gate fixtures are committed in `content/overlays/` (`m7-gate.json`: Crusader `cost.money` 675, Tomahawk `range` x 1.15) and synthetic ones in `packages/sim/tests/fixtures/overlays/`. A person's presets
live outside the repo, the install and MEGA (`~/Library/Application Support/generals-engine/overlays` on crichton, decision M7-S3).

## Reading forward to `gen.rules/5`
`readsForward` chains: an overlay written for `^3` or `^4` applies to a major-5 ruleset (`READ_FORWARD` = 3->4, 4->5); `^2` does not, `^5` needs no help. The one new live field is `gameData.maxTunnelCapacity` (assigned in place by `content/live.ts`, never into the shared default game data); an overlay that sets it targets `gen.rules/5` (`schemaOf`).
