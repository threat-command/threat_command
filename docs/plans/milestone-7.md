# Milestone 7 plan: the tuning loop

Oct 19, 2026 · architect · against `main` at 391bc22 (M6 WP-A and WP-D merged; WP-B and WP-C integration in progress in `.evie-worktrees/threat_command-agent-a9fd3ac1fccfbcb0f`, last commit 259ee9f)

**Gate (architecture doc):** the in-game panel and a Generals Forge overlay export both change a live game, and revert cleanly.

Tags: **[verified]** = checked in code or on the stock pack this session (`/private/tmp/gen-packs-m6`, a `gen.rules/3` import); **[unverified]** = believed, must be checked by the named package; **[est]** = estimate.

---

## 1. Summary

A tuning overlay is a small JSON patch (`gen.overlay/1`) on top of the `zh-rules` ruleset. It addresses entries by kind and id and fields by engine path, with array items picked by key. It has four ops: `set`, `add`, `mul` and `clone`. One pure function in `@threat-command/packs`, `applyOverlays(ruleset, stack)`, applies a stack of overlays to the ruleset files and returns the patched files, a per-field trace (base value, each overlay's change, result) and errors with full paths. Overlays apply in two places, and both use that function:

1. **At game start, before compile.** The game, the scenario runner and the CLI apply the stack to the ruleset files, then `compileContent` runs as today. The sim never sees an overlay, and the content hash covers it.
2. **Live.** The in-game panel sends an `overlay.apply` command that carries the whole new stack. The command goes into the command log like any other, so scenarios and replays carry it. In tick step 1 the sim re-applies the stack to its private copy of the base ruleset and recompiles only the entries that changed. It then updates the compiled weapon, armour, locomotor and template objects **in place**. Every existing reference sees the new values, as EA's live template pointers do. Components that keep derived copies (locomotors) or reference an id (weapon, armour and locomotor slots) rebind through a new `onContentChanged` hook. A registry lists every field that may change live; a stack that touches any other field is refused as a whole, and the panel offers a restart instead.

The panel lives in the game. It lists the selected unit's tunable fields and writes edits into the active overlay. It saves through the File System Access API, falls back to a download, and can also save through an opt-in dev endpoint that writes only to a configured overlays directory outside the install. It switches presets and has a one-click **Vanilla** (an empty stack).

Generals Forge gets an "Export engine overlay" button. The translation from Zero Hour to the engine lives in `@threat-command/importer/forge`, because it is importer knowledge (principle 2): Forge INI field names and attribute contexts map to engine paths. The weapon-clone rule is decided against a reference index built by the engine's own rules import. Forge consumes this code as a vendored single-file bundle. It builds and tests on a Forge worktree branch that stays local (not pushed, no PR, decision M7-S2 as changed by solar.io) and is not deployed.

Trade-offs taken: in-place updates of the compiled definitions, not a content-handle refactor (about 35 files read content today) and not a replay from tick 0, which gives the wrong semantics and is too slow. The live set is an explicit whitelist, not "anything". Clone-or-share is decided conservatively: when in doubt, clone, which is always what Forge's `.big` export means.

**Size [est]:** phase 0 ≈ 2, WP-A ≈ 12, WP-B ≈ 11, WP-C ≈ 9 (engine 5, Forge 4), integration ≈ 2, ≈ 36 agent-days in total. At M5 and M6 throughput (≈ 90–100 estimated agent-days per 4–5 wall-clock hours with four coders) that is roughly two to three hours of wall clock after phase 0.

---

## 2. Context and requirements

### 2.1 User journeys

- **J1 (in-game).** solar.io is in a skirmish. He pauses, selects a Crusader and opens the tuning panel (`T`). He sees cost, build time, health, the gun's damage, range and reload, armour and movement. Each field shows its base value, what each overlay changes and the result. He sets the gun's damage to 90 for "this unit only", resumes, and sees each hit take 90.
- **J2 (presets).** He saves the overlay as `owner-crusader-buff`, switches to another preset, then clicks **Vanilla**. The game is back on stock values without a restart.
- **J3 (Forge).** In Forge he makes a profile with Crusader cost 700 and Tomahawk range 400, clicks "Export engine overlay", loads the file in the game panel and applies it, live or at the next start.
- **J4 (regression).** A scenario with an overlay changes its outcome as predicted from the data. The same scenario with the overlay removed gives the original golden hashes.

### 2.2 Non-functional requirements

- **Determinism:** a live apply is a logged command. A replay gives the same hashes headless and in Chrome. An apply that leaves the effective content equal to the start content changes no hash bytes.
- **Latency:** a live apply on the stock ruleset takes ≤ 500 ms in the worker (once, while paused) [target]. A preview (trace and live classification) for one template takes ≤ 50 ms [target].
- **Safety:** nothing writes into the Zero Hour install or `GEN_ZH_DATA`. The dev write path is off unless `GEN_OVERLAY_DIR` is set, only accepts `<id>.json` names inside that directory, and only accepts valid overlays.
- **Longevity:** the overlay has a versioned JSON Schema and a one-page spec (`docs/formats/overlay.md`). A ruleset schema bump ships an overlay converter (`migrateOverlay`).
- **No new runtime dependencies** (decisions log, "Dependencies"). The Forge bundle is built with the pinned Vite already in the repo.

### 2.3 Constraints and assumptions

- Principle 2: no INI name or Zero Hour module name in an overlay path, the sim, `@threat-command/packs` or `apps/`. Ids (`zh.<name>`) and opaque component keys (`ModuleTag_02`) are allowed, as in the ruleset.
- Principle 5: tuning never edits base data. Overlays live beside the packs, never inside them.
- The game builds its ruleset in the browser from the `.big` files, always with the `stock` profile (`apps/game/src/data/gameData.ts:118`) [verified]. Vanilla is therefore exactly "stock profile plus an empty stack".
- Forge is a separate production app on pilot. The M7 Forge work is a local branch: not pushed, no PR, no deploy until solar.io says so (M7-S2).
- M6's phase 2 integration is still running. M7 phase 0 must start after it merges (section 13.6). Two pieces can start before that: WP-C's engine half (new files only) and the Forge half (another repo).

---

## 3. Verified facts the design rests on

| # | Fact | Where |
|---|---|---|
| F1 | `compileContent` runs once at load. Weapons, armours and locomotors are `Map`s by id; templates are id-sorted and their `index` is hashed. | `packages/sim/src/content/compile.ts` [verified] |
| F2 | Combat looks weapons up by id when it builds a weapon set and when a projectile detonates. A `Weapon` holds its `WeaponDef` object (`readonly def`) and reads it on every shot. | `combat/weaponSet.ts:96`, `combat/runtime.ts:49`, `combat/weapon.ts:67` [verified] |
| F3 | Locomotion builds a **copy** per object (`locomotorFromContent(d)`) when the object is created, so existing objects would not see a changed `LocomotorDef`. | `move/locomotion.ts:613`, `move/locomotor.ts:144,227` [verified] |
| F4 | Production recomputes build time from the template every frame. Cost is read from the template when production is queued or charged. | `production/production.ts:3,100,222`, `player/economy.ts:185–190` [verified] |
| F5 | The body copies `maxHealth` when it is created (EA does the same); `setMaxHealth` exists for upgrades. | `combat/body.ts:91,130` [verified] |
| F6 | Vision reads `template.shroudClearRange` and the AI reads `template.visionRange` from the template object. | `vision/index.ts:138`, `ai/basic.ts:36` [verified; whether vision reads it on every update or only once is unverified: WP-A's live test settles it] |
| F7 | The real parts transform content before the world sees it (`withEngineComponents` adds `weapons`, `locomotion` and `physics` components), and `combatDataFromContent` captures the weapon and armour maps. | `scenario/assembly.ts:87–134` [verified] |
| F8 | `World.hash()` concatenates the rng, objects, components and services. There is no content in it today. | `core/world.ts:283–337` [verified] |
| F9 | Every native field has a type in the `FIELDS` table (`int`, `num`, `enum` ...), and component configs have descriptors (`simComponentsV2/V3.ts`). | `packages/packs/src/validateRules.ts:120` [verified] |
| F10 | Array keys exist: weapon and armour sets are keyed by `key` (sorted conditions joined by `+`, `""` for none), set weapons by `slot`, locomotor sets by `set`, components by `key` (module tag). | `docs/formats/ruleset.md` "Entry shapes" [verified] |
| F11 | Stock: `zh.AmericaTankCrusader` costs 900, builds in 10 s, has `ModuleTag_02:body.active` with maxHealth 480, and its primary weapon is `zh.CrusaderTankGun` (60 damage, 150 range, 2000 ms). `zh.AmericaVehicleTomahawk` fires `zh.TomahawkMissileWeapon`, range 350. | stock pack [verified] |
| F12 | **Weapons are widely shared.** `zh.CrusaderTankGun` is used by 7 objects, among them `zh.GLALightTank` and two USA drones. `zh.TomahawkMissileWeapon` is used by 5. 141 of the 218 weapons named in weapon sets have more than one user object. | stock pack [verified] |
| F13 | Forge's data model: `unit_attributes(unit_id, attribute, current_value, default_value, source_file, source_line, source_context)`, and `profiles` plus `profile_changes(unit_id, attribute, original_value, value)`. `modified_data` was **dropped** in Forge phase 19f, so the architecture doc's "`modified_data` / `original_data`" wording is out of date. | `C-C_ZH_mod/packages/db/src/schema.ts` [verified] |
| F14 | Forge's `source_context` is one of `object`, `body:<class>:<tag>`, `behavior:<class>:<tag>`, `locomotor:<name>:<SET_cond>`, `weapon:<name>:<SLOT>:Conditions=<expr>` (`None` for none). Forge tracks **one** weapon per unit (the primary, preferably). Its `.big` export clones weapons **and locomotors** as `<name>_MOD_<Object>`. | `core/src/attributeContext.ts`, `extractor/src/extractionService.ts:298–330`, `exportPlannerV2.ts:104` [verified] |
| F15 | Forge's 47 editable attributes are listed in `EDITABLE_ATTRIBUTES`. | `packages/db/src/client.ts:973` [verified] |
| F16 | Forge reads `source_files/INIZH.big` [verified present]. Whether that file is byte-identical to the stock `INIZH.big.stock.bak` is **[unverified]**: WP-C checks. |  |
| F17 | Importer name tables exist for weapon-set and armour-set conditions (`WEAPON_SET_CONDITIONS`, `ARMOR_SET_CONDITIONS`). | `packages/importer/src/rules/map/names.ts:105,115` [verified] |
| F18 | Packages are TypeScript-source exports (`"exports": {".": "./src/index.ts"}`), with no build step. Forge's packages build with `tsc -b`; its web app is Next 16 and its DB uses `better-sqlite3`. | package.json files [verified] |
| F19 | The dev data plugin is read-only (GET and HEAD only, `405` otherwise), checks the host against loopback plus an allowlist, and resolves real paths so a request cannot escape its root. | `packages/client/src/dev/devDataPlugin.ts` [verified] |
| F20 | The scenario format already writes ruleset schema ranges as caret strings (`^1`, `^3`), but nothing parses them. | `packages/packs/src/simScenario.ts:26` [verified] |

---

## 4. Acceptance criteria (the gate)

Each criterion is pass or fail, with the check that proves it.

**AC1. Overlay format and applier**
1. `validateOverlay` accepts every example in `docs/formats/overlay.md` and rejects each listed bad document with the stated code and the full path (literal string comparison in `packages/packs/tests/overlay.validate.test.ts`).
2. `applyOverlays(stock, [O])` with O = `content/overlays/m7-gate.json` (Crusader `cost.money` set 675; Tomahawk weapon `range` mul 1.15) gives 675 and 402.5. Every other field of all 2,114 objects and 363 weapons is deep-equal to the base (real-data test, `GEN_ZH_DATA`).
3. Stack order: [set 700, then mul 1.1] gives 770; reversed, it gives 700. Trace steps are listed in stack order.
4. Errors abort the whole stack (no partial result) and name overlay id, patch index, kind, entry and path.

**AC2. Live apply and revert**
1. In `synthetic/m7-live-damage`, `overlay.apply` at tick T changes an existing unit's damage, and the target's kill tick moves to the tick predicted from damage, delay, armour and health. Hashes equal the no-overlay run for ticks < T.
2. Apply at T, then revert (an empty stack) at the same tick: every recorded hash equals the base run's, byte for byte.
3. Apply at T, revert at T2 > T: from T2 on, every compiled definition deep-equals the base compile, and the content hash equals the base.
4. A stack that changes a restart-only field (for example `geometry.majorRadius`) is refused (`overlayNotLive`, paths listed) and nothing changes.
5. The live apply of the stock gate overlay takes ≤ 500 ms in the worker (measured, logged in the integration notes) [target].

**AC3. Pre-compile overlays and scenarios**
1. `zh/m7-crusader-cost`: with the gate overlay (Crusader 900 → 675), a player with $2,700 completes 4 Crusaders by tick N; without it, 3. N and the counts are derived from the cost and the 10 s build time.
2. `zh/m7-tomahawk-range`: with range ×1.15, a Tomahawk fires at a target placed 380 away (> 350, ≤ 402.5) that it never fires at without the overlay (an immobile shooter, or a predicted tick difference; see 11.2).
3. Each m7 scenario run without its overlay reproduces the base golden hashes (revert proven pre-compile).

**AC4. In-game panel (Chrome, Agent Brave)**
1. Selecting a Crusader lists at least: cost, build time, max health, primary weapon damage, range, delay, clip and reload, armour percentages, speed, acceleration and turn rate, each with base, overlay steps and result.
2. A damage edit (scope "this unit only") applied mid-fight is visible in the next hit's damage (inspect panel or event log), and a GLA Light Tank's gun is unchanged.
3. Save → reload the page → open → apply gives the same values. This works through the dev endpoint and through the download/upload fallback.
4. **Vanilla** restores stock values in one click; the HUD shows "Vanilla".

**AC5. Forge export**
1. In the Forge branch, "Export engine overlay" on a profile produces a document that passes `validateOverlay` (Forge test plus an engine-side check of the same file).
2. Clone rule: a weapon change on 1 of 7 users gives a `clone`, a patch on the clone, and a `set` of that unit's weapon-set ref. A change shared by every user (with no non-weapon-set reference) gives one patch on the shared id.
3. Semantic equivalence (real data): after the exported overlay is applied, every changed (object, attribute) resolves to Forge's value, and every other object's effective weapon, locomotor, body and cost values are unchanged.
4. The exported file loads in the game panel and changes a live game (AC4-style check in Chrome).

---

## 5. Architecture overview

### 5.1 Data flow

```
Forge (pilot, Next.js)                      engine repo
  profile_changes + unit_attributes ──┐
  source_files/INIZH.big ─────────────┤  vendor/gen-forge-bridge  (bundle of @threat-command/importer/forge)
                                      └─> forgeProfileToOverlay(profile, referenceIndexFromIni(big)) ──> <id>.json (gen.overlay/1)
                                                                                                    │ download
In-game panel (apps/game, @threat-command/client/tuning) ── edits ──> active overlay ── save ─> FSA / download / dev endpoint (GEN_OVERLAY_DIR)
        │ open / switch / Vanilla                                                                   │
        ▼                                                                                           ▼
   overlay stack ─────────────┬─────────────────────────────────────────────────────────────────────┘
                              │
     game start / scenario:   applyOverlays(base files, stack) ─> compileContent ─> realParts ─> createSim   (pre-compile)
     mid-game:                command {type:'overlay.apply', stack} ─> world step 1 ─> content/live.ts:
                                applyOverlays(private base, stack) → incremental compile → classify (liveFields) →
                                in-place update of defs → onContentChanged hooks → live hash bytes
```

`@threat-command/packs` owns the format, validation, path grammar, application and trace (pure, browser-safe, shared by game, sim, CLI and the Forge bundle). The sim owns liveness: which fields may change mid-game and how running objects pick them up.

### 5.2 File layout and owners (P0 creates every new file as a stub; owners fill them)

| Area | Files | Owner |
|---|---|---|
| Format types, path and targets grammar | `packages/packs/src/overlay.ts` (types, codes), `overlayPath.ts` (parser, `OVERLAY_ARRAY_KEYS`, `OVERLAY_REF_FIELDS`), `overlayTargets.ts` (range parser) | **P0** (real, with tests) |
| Validator, applier, trace, converter, schema | `packages/packs/src/{validateOverlay,applyOverlay,migrateOverlay}.ts`, `packages/packs/schemas/overlay.schema.json`, `packages/packs/tests/overlay.*.test.ts` | **A** |
| Live content | `packages/sim/src/content/{overlays,live,liveFields}.ts`, `packages/sim/src/commands/overlay.ts`; hooks in `move/locomotion.ts`, `move/locomotor.ts`, `combat/weaponSet.ts`, `combat/weapon.ts`, `combat/armor.ts` (only the `onContentChanged` / `rebindDef` additions) | **A** |
| Runner, CLI, scenarios | `packages/sim/src/scenario/run.ts` (overlays, private compile, `liveContent` in the result), `packages/sim/cli/scenario.ts` (`--overlay`), new `packages/sim/cli/overlay.ts` (`validate`, `explain`), `packages/sim/scenarios/{synthetic,zh}/m7-*.json`, `content/overlays/m7-*.json` | **A** |
| Specs | `docs/formats/overlay.md` (P0 writes it from section 6, A refines), `docs/components/live-content.md` | P0 → **A** |
| Panel model and storage | `packages/client/src/tuning/{catalog,model,provenance,storage,presets}.ts`, `packages/client/src/dev/overlayStorePlugin.ts`, `packages/client/tests/tuning/*.test.ts` | **B** |
| Panel UI and host | `apps/game/src/ui/tuningPanel.ts`, `apps/game/src/sim/tuningHost.ts`, `apps/game/src/styles.css` (panel block), `apps/game/vite.config.ts` (plugin wiring), `apps/game/tests/tuning*.test.ts`, `scripts/game-service.sh` (`GEN_OVERLAY_DIR`) | **B** |
| Bridge (engine side) | `packages/importer/src/forge/{index,map,references,export}.ts`, `packages/importer/tests/forge/*.test.ts`, `packages/importer/tests/realdata/forge.real.test.ts`, `scripts/build-forge-bridge.mjs`, `docs/formats/forge-bridge.md` | **C** |
| Forge side (other repo) | worktree branch `feat/engine-overlay-export` in `C-C_ZH_mod`: `vendor/gen-forge-bridge/*`, `packages/tooling/src/engineOverlay.ts`, `apps/web/src/app/api/export/overlay/route.ts`, `apps/web/src/lib/export-overlay.ts`, the button in `components/console/screens/export-screen.tsx` and `console/top-header.tsx`, tests, Forge `docs/` | **C** |
| Contracts | `packages/sim/src/contracts.ts`, `packages/sim/src/index.ts`, `packages/packs/src/{index,sim}.ts` exports, `packages/packs/src/simScenario.ts` (v3), `apps/game/src/sim/protocol.ts`, the delegation lines in `simHost.ts`, `app.ts` and `hud.ts` | **P0 only**. Changes later go through the orchestrator |

---

## 6. Overlay format v1 (`gen.overlay/1`), the content of `docs/formats/overlay.md`

### 6.1 Document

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
| `id` | `^[a-z0-9][a-z0-9-]{0,63}$`; the file name is `<id>.json` |
| `label` | non-empty string; `description` optional |
| `targets.pack` | the ruleset pack id (`zh-rules`, or `fixture:<name>` for synthetic rulesets) |
| `targets.schema` | a range over the ruleset schema integer: `"3"`, `"^3"` (the same as `3`: integer schemas have no minor), `">=2"`, `"2 - 3"`, unions with `"||"`. Parsed by `overlayTargets.ts`; nothing else is accepted |
| `madeAgainst` | optional; `contentHash` of the compiled base it was made on. A mismatch is a **warning** (`base-changed`), never an error |
| `source` | optional; `tool` is one of `game-panel`, `generals-forge`, `hand`; `ref` (Forge profile id or null); `exportedAt` (ISO string) |
| `patches` | list, applied in order; may be empty (a no-op overlay is valid) |

Unknown keys are errors, as in every pack format. Writers use `stableJson`.

### 6.2 Ops

| Op | Fields | Meaning |
|---|---|---|
| `set` | `kind, entry, path, value` | Replace the field. `value` must have the field's type (`FIELDS`, or the component descriptor for `config` paths). Ints must be integers. Enums must be listed values. A whole array or tuple may be set (`experience.value`, `locomotorSets[set=normal].refs`). Pins a value across re-imports |
| `add` | `kind, entry, path, value: number` | Number fields only: `field + value`. Survives a re-import |
| `mul` | `kind, entry, path, value: number` | Number fields only: `field * value`. Survives a re-import |
| `clone` | `kind, entry (new id), from` | Allowed kinds: `weapons`, `armors`, `locomotors`, `objects`. Copies the **current effective** entry `from` (after every earlier patch in the stack) under the new id. Later patches address the clone by its id. If `entry` already exists **and** was made by a clone of the same `from`, the clone is a no-op with the warning `clone-reused`, so two overlays that clone the same thing stack. Any other existing id is the error `clone-exists` |

**Integer fields** (`int` in `FIELDS`: `cost.money`, `clipSize`, `*Ms`, `experience.*`) round half away from zero after `add` or `mul`. The trace marks the step `rounded: true`. `set` with a non-integer is an error.

**No `remove` op in v1.** Neither editor needs it: a reverted field is a patch the editor drops, and the clone rule only adds. Removing an array item (a weapon from a set, a component) would make an entry's structure overlay-dependent, and every such change is restart-only anyway. The validator rejects unknown ops, so `remove` can come as `gen.overlay/2` when a unit pack needs it.

**Clone ids.** These are not ruleset-pack ids, so they use the overlay namespace `ov.`. The panel and the Forge exporter both write `ov.<FromName>_MOD_<ObjectName>` (`<FromName>` without its namespace), the same suffix Forge's `.big` export uses, so the same intent gives the same id from either editor. `ov.` ids may be patched and referenced like any other.

### 6.3 Paths

```
path     := step ('.' step)*
step     := name selector*
name     := [A-Za-z_][A-Za-z0-9_]*
selector := '[' key '=' value (',' key '=' value)* ']'
value    := any characters; ']' ',' '\' escaped with '\'; may be empty
```

- Paths use the engine field names of `docs/formats/ruleset.md`. Record maps use a plain step: `damagePercent.armorPiercing`.
- **Arrays are addressed by key, never by index.** `OVERLAY_ARRAY_KEYS` (P0, `overlayPath.ts`) lists every array that can be descended into, with its key fields:

  | Kind | Array | Key |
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

  Any other array can only be the **end** of a path, with `set` (the whole list).
- A selector must name all of the array's key fields and match exactly one item: `no-such-item` if none, `ambiguous-key` if more than one (a corrupt base).
- `components[key=X].config.<field>` is checked against the descriptor of that component's `type` (`simComponentsV2/V3`). Configs of types without a descriptor (`unported`, `config: {}`) cannot be patched (`no-descriptor`).
- **Reference fields** whose target an overlay may change are listed in `OVERLAY_REF_FIELDS`: `weaponSets[].weapons[].ref` → `weapons`, `armorSets[].armor` → `armors`, `locomotorSets[].refs` → `locomotors`. After the stack is applied, every one of them must name an existing entry (`dangling-ref`).
- `id` and every `unmapped` field are never patchable (`immutable-field`).

### 6.4 Units

Overlays are written in **ruleset units**: the unit is in the field name, as the INI writes it (ms, s, degrees, deg/s, percent, distance per second). `mul 0.5` on `delayBetweenShotsMs.min` and `.max` doubles the rate of fire. `add 25` on `damagePercent.armorPiercing` adds 25 percentage points. The content compiler converts to ticks, radians and multipliers exactly as it does for the base (`docs/components/content-units.md`). An overlay never contains sim units.

### 6.5 Stacking and conflicts

- A **stack** is an ordered list. The base is the compiled pack's ruleset files; overlay 1's patches apply in file order, then overlay 2's, and so on. Each patch sees the result of everything before it.
- `set` then a later `mul` gives `set value × k`. A later `set` replaces whatever came before. Nothing else is a conflict: stacking is sequential by definition.
- Inside one overlay, a second patch on the same `(kind, entry, path)` is a warning (`repeated-path`) and applies in order. The panel never writes one.
- **The whole stack applies or nothing does.** Any error rejects the stack, so a game never runs on a half-applied preset.
- `targets` is checked per overlay against the base's schema number. Out of range is the error `targets-mismatch`; the game loader then tries `migrateOverlay(doc, schemaMajor)` and shows "migrated from ^3" when it succeeds. In M7 the converter table `MOVED_PATHS` is empty: a schema bump that moves no touched path only widens `targets`. **Schema policy addition** (`docs/formats/ruleset.md`): every `gen.rules/N` bump fills `MOVED_PATHS` for the paths it moves.
- Duplicate overlay ids in one stack are the error `duplicate-overlay`.

### 6.6 Errors and warnings

`OverlayIssue = { severity: 'error'|'warning', code, overlay: id, patch: index|null, kind?, entry?, path?, message }`. `path` is the patch's full path string as written. `message` names the failing step, for example `weaponSets[key=upgraded]: no item with key "upgraded" (have "", "playerUpgrade")`.

Codes: `bad-document`, `bad-id`, `unknown-key`, `bad-op`, `bad-kind`, `bad-path`, `unknown-entry`, `unknown-field`, `no-such-item`, `ambiguous-key`, `not-addressable` (an array not in the key table), `no-descriptor`, `immutable-field`, `bad-value`, `not-a-number`, `clone-exists`, `clone-kind`, `dangling-ref`, `invalid-result` (the patched entry fails `validateRulesFile`), `targets-mismatch`, `duplicate-overlay`; warnings `repeated-path`, `base-changed`, `clone-reused`.

Validation has two levels: `validateOverlay(doc)` is structural and needs no ruleset (the panel's file open, Forge's export test). `applyOverlays(base, stack)` resolves paths against the ruleset and returns errors.

### 6.7 API (`@threat-command/packs`, also exported from `@threat-command/packs/sim`)

```ts
export const OVERLAY_SCHEMA = 'gen.overlay/1';
export interface OverlayV1 { schema; id; label; description?; targets: { pack: string; schema: string }; madeAgainst?; source?; patches: OverlayPatchV1[] }
export type OverlayPatchV1 =
  | { op: 'set'; kind: RulesKindV3; entry: string; path: string; value: JsonValue }
  | { op: 'add' | 'mul'; kind: RulesKindV3; entry: string; path: string; value: number }
  | { op: 'clone'; kind: 'weapons' | 'armors' | 'locomotors' | 'objects'; entry: string; from: string };
/** Ruleset files by kind, as `rulesetFromFiles` reads them; never mutated. */
export type RulesDocs = Readonly<Record<string, { schema: string; entries: readonly unknown[] }>>;
export function validateOverlay(doc: unknown): OverlayIssue[];
export function applyOverlays(base: RulesDocs, stack: readonly OverlayV1[]):
  { ok: true; rules: RulesDocs; touched: TouchedEntries; trace: OverlayTrace; warnings: OverlayIssue[] } | { ok: false; errors: OverlayIssue[] };
export function migrateOverlay(doc: OverlayV1, toSchemaMajor: number): { doc: OverlayV1; migrated: boolean } | { error: OverlayIssue };
export function parsePath(path: string): PathStep[] | OverlayIssue;     // P0
export function targetsMatch(range: string, schemaMajor: number): boolean | OverlayIssue; // P0
export function stackHash(stack: readonly OverlayV1[]): string;           // FNV-1a 32 of canonical JSON, 8 hex
```

Copy-on-write: `applyOverlays` deep-copies only the entries a patch touches, and returns `touched` (kind → id set, clones included). The base is never mutated (a test freezes it).

---

## 7. Applying overlays

### 7.1 Pre-compile (game start, scenarios, CLI): the default path

- `SimSetup` gains `overlays?: OverlayV1[]`. `SimHost.contentFor` runs `applyOverlays(setup.files, setup.overlays)` before `rulesetFromFiles` → `compileContent`. A failed stack is an `error` message, and the game does not start.
- Fixture rulesets (`kit.ruleset()` returns a `RulesetInput`) go through `content/overlays.ts`: `rulesetInputToDocs` / `docsToRulesetInput` adapters, so fixtures and real packs share one applier.
- `gen.scenario/3` adds `overlays?: (string | OverlayV1)[]`. Paths are read by the CLI relative to the working directory, as roster paths are. The runner applies them before compile. A `/3` document may also use the `overlay.apply` command (7.2). Files at `/0`–`/2` stay valid unchanged (same versioning rule as before).
- CLI: `npm run scenario -- <files> --overlay <file> [--overlay <file>]` appends to the scenario's own list. `npm run overlay -- validate <file>` and `npm run overlay -- explain <file>... --packs <dir> [--entry zh.X]` print the issues and the trace table.
- The content hash naturally covers the overlays (it hashes the compiled input), so a changed outcome is explained in every scenario result.

### 7.2 Live: `overlay.apply`

**Command:** `{ type: 'overlay.apply'; player: PlayerIndex; stack: readonly OverlayV1[] }`. The stack is the full desired stack, not a delta, so the command is idempotent and a replay needs no history. It is logged like every command, with its source. Refusals:
- `overlaysDisabled`: the world was not created with live content (below).
- `overlayNotAllowed`: source `ai` (controllers never tune).
- `overlayInvalid`: `applyOverlays` failed; the issues go into the rejection detail.
- `overlayNotLive`: the stack changes a field the live registry does not allow; the restart-only paths go into the detail.

**World contract (P0):** `SimConfig.live?: { ruleset: RulesetInput; prepare(c: SimContent): SimContent }`. With `live` set, the world owns a **private** compile. The caller must pass content compiled for this world alone: the host already compiles per `init`, and the runner compiles per run when a scenario has overlays or `overlay.apply`. `realParts` sets `prepare = withEngineComponents`. Rule: **content may be shared between worlds only when neither has `live`.** Test: two worlds, one applies, the other's defs are unchanged.

**Tick step 1 handler (`commands/overlay.ts` → `content/live.ts`):**
1. `applyOverlays(baseDocs, stack)`: the base is the world's own start ruleset (the pre-compile overlays already applied), held as docs.
2. **Incremental compile** of `touched` entries only: `compileWeapon`, `compileArmor`, `compileLocomotor` per id; `compileTemplate(entry, sameIndex)` then `prepare` for changed objects. A property test checks it against a full compile (random overlays from the catalogue; deep equality).
3. **Classify** every changed leaf against `liveFields.ts` (7.3). Any `restart` change, or a new `objects` id, refuses the whole command.
4. **Update in place**, keeping identity:
   - `WeaponDef`, `ArmorDef`, `LocomotorDef`: `Object.assign(old, next)` and delete removed keys. New clone ids are inserted into the same `Map` objects, so combat's captured maps see them. A clone id that is no longer in the stack is removed after step 5.
   - `TemplateDef`: assign the changed top-level fields (`cost`, `visionRange`, `shroudClearRange`, `experience`, `weaponSets`, `armorSets`, `locomotorSets`, `components`). `index`, `kinds`, `geometry` and `layer` never change live.
5. **Rebind hooks:** for every live object in ascending id order, for each component in module order, call `onContentChanged?(ctx, change)`. `change` = `{ weapons: Set<id>, armors, locomotors, templates: Set<templateId> }`.
   - The weapons component (`weaponSet.ts`): when its template changed, compare the set and slot refs. For a changed ref in an existing `(set key, slot)`, swap the `Weapon`'s def (`rebindDef(def)`, a new method on `Weapon`) **keeping ammo, reload and barrel state**. Changed set structure cannot get here (it is restart-only).
   - Locomotion: re-derive `locomotorFromContent` for changed locomotor ids, or for changed `locomotorSets[].refs` of its template, and give the result to `Locomotor.rebind(def)`, keeping velocity and state.
   - Armour sets: re-resolve the armour of the active set when its id or its template's armour ref changed.
   - Body: nothing (maxHealth is `newObjects`).
6. **Hash and state:** the world keeps `liveDiff`, the canonical sorted list of `(kind, id, path, value)` leaves where the current compiled content differs from the start content. `World.hash()` writes `u32 fnv(liveDiff)` **only when `liveDiff` is non-empty**. So no existing golden hash moves, and apply plus revert in one tick gives the base hashes. `world.contentState()` returns `{ startContentHash, stackHash, liveDiffHash, applies }`.
7. Emit the event `overlayApplied { stackHash, changed: n, live: n, newObjects: n }`.

**Why in place:** about 35 sim files read content today (combat data, production, availability, AI ...), and some capture it at assembly (F7). A content-handle refactor touches all of them and still needs the per-object rebinds. Replay from tick 0 has the wrong meaning (the change would have been true all game) and would take tens of seconds at 18,000 ticks. In-place updates match EA, where `Weapon`, `Locomotor` and `Armor` hold template pointers. The risk is a forgotten derived cache. The registry and one test per registry row contain that risk (7.3).

**Pause UX:** a command enqueued while paused applies on the next tick (resume or step). The panel shows "pending: applies when the game resumes". The preview (7.4) is instant, so solar.io sees the result before resuming.

### 7.3 Live-field registry (`packages/sim/src/content/liveFields.ts`)

Rows are `(kind, path pattern, policy)`. `live` = existing objects use the new value from their next read. `newObjects` = only objects created afterwards. Anything not listed is `restart`. **Every row has a named test** in `tests/content/live.test.ts` proving the stated pickup on an existing object (or its absence, for `newObjects`).

| Kind | Path pattern | Policy | Pickup |
|---|---|---|---|
| weapons | `damage.primary`, `.secondary`, `.primaryRadius`, `.secondaryRadius`, `range`, `minRange`, `delayBetweenShotsMs.min/max`, `clipSize`, `clipReloadMs`, `autoReloadWhenIdleMs`, `preAttackDelayMs`, `projectileSpeed`, `scatter.radius`, `scatter.vsInfantry`, `bonuses[..].percent` | live | in place (F2); a projectile in flight keeps its speed; a shot already fired detonates with the def it reads at detonation |
| armors | `damagePercent.*` | live | in place |
| locomotors | `speed`, `speedDamaged`, `minSpeed`, `acceleration`, `accelerationDamaged`, `braking`, `turnRateDegPerSec`, `turnRateDamagedDegPerSec`, `lift`, `liftDamaged` | live | `onContentChanged` rebind (F3) |
| objects | `cost.money`, `cost.buildTimeSec` | live | next queue or charge; an item in production recomputes its time per frame (F4, as EA does) |
| objects | `vision.range`, `vision.shroudClearRange` | live | template read (F6; the test settles whether vision refreshes every update) |
| objects | `experience.value`, `experience.required` | live [unverified read site] | read when a kill is scored |
| objects | `components[key=*].config.maxHealth`, `.initialHealth` (body types) | newObjects | the body copies them at create (F5, EA) |
| objects | `weaponSets[key=K].weapons[slot=S].ref`, `armorSets[key=K].armor`, `locomotorSets[set=X].refs` (existing K, S, X) | live | ref swap in `onContentChanged` |
| weapons, armors, locomotors | `clone` | live | new map entries |
| objects | `clone`, and every other field | restart | refused live; the panel offers "Restart with this stack" |

The panel's catalogue (9.2) offers only `live` and `newObjects` fields. Restart-only changes can come only from a file (a Forge export never produces one: section 10.2).

### 7.4 Worker preview (no sim mutation)

`tuning.preview {stack}` → `applyOverlays` + incremental compile + classify, against the worker's base docs. It returns `{ ok, issues, trace for the requested templates, classification: {live[], newObjects[], restart[]}, stackHash }`. `tuning.describe {template}` returns the catalogue rows for one template with base, steps and result (section 8). Both run in `apps/game/src/sim/tuningHost.ts`.

---

## 8. Per-field provenance view

`OverlayTrace` (from `applyOverlays`) is a map keyed `kind|entry|path` to `{ base: JsonValue | undefined, clonedFrom?: id, steps: { overlay, patch, op, value, before, after, rounded? }[], result }`.

- `base` is the value in the stack's base ruleset. For an `ov.` clone it is undefined and `clonedFrom` names the source; the panel shows "cloned from zh.CrusaderTankGun (60)".
- Displayed in **ruleset units** with the unit from the field suffix (`Ms` ms, `Sec` s, `DegPerSec` °/s, `Percent` %). The panel also shows the derived per-shot or per-second figure where it helps: reload in shots per minute, speed in cells per second [nice-to-have].
- Through a reference: a weapon field shown for a Crusader is the trace of the weapon the Crusader's set resolves to **after** the stack, with a "via" line (`weaponSets[key=].weapons[slot=primary] → ov.CrusaderTankGun_MOD_AmericaTankCrusader`).
- The same table is printed by `npm run overlay -- explain` (WP-A), so the panel and the CLI agree by construction (one function).

---

## 9. In-game balance panel

### 9.1 Layout and flow

A right-side drawer in `apps/game`, opened with `T` or a HUD "Tuning" button. Opening it does not pause; a "Pause while tuning" toggle remembers its state in localStorage. Sections:

1. **Stack bar:** chips for each overlay in order. The **active** overlay is always the top of the stack, so edits apply last and are never shadowed. Buttons: **Vanilla**, Open…, New, Save, Save as…, and Restart with this stack (shown only when needed).
2. **Unit:** the selected object's template (first of the selection), or a searchable template picker (ids and labels of the roster's templates).
3. **Field groups:** Cost (money, build time) · Body (max health, initial health: badge "new units") · per weapon slot of each weapon set (damage, radii, range, min range, delay min and max, clip, clip reload, pre-attack delay, projectile speed, scatter) · Armour (damage percent per type) · Movement (normal set: speed, damaged speed, acceleration, braking, turn rate) · Vision (range, shroud clear).
4. **Each row:** base → steps (expandable) → current result; an input; an op selector (`=`, `+`, `×`, default `=`); a live badge (`live`, `new units`); a reset (removes the active overlay's patch for that row).
5. **Shared-reference rows** (a weapon, armour or locomotor with more than one user, from the reference index of 10.3 computed over the worker's ruleset): a scope switch, **"Only <label>" (default)** or **"All N users"** with the list. "Only" writes a `clone` (or reuses one) plus the ref `set`, then patches the clone. This default exists because 141 of 218 weapons are shared (F12): an edit to the Crusader's gun must not silently buff the GLA Light Tank.
6. **Apply** sends `overlay.apply` with the stack (preview first; refused if anything is restart-only).

### 9.2 Model (`@threat-command/client/tuning`, pure, unit-tested, no DOM)

- `catalog.ts`: `TUNABLE_FIELDS`, rows `{group, label, kind, pathPattern, unit, liveHint}` with engine names only. A consistency test checks that every row's `(kind, pathPattern)` is `live` or `newObjects` in the sim registry.
- `model.ts`: `edit(active, row, value, op, scope) → OverlayV1`. There is one patch per `(kind, entry, path)`: a second edit replaces it, and a reset removes it. "Only this unit" emits the clone, the ref and the patch in that order, idempotently.
- `presets.ts`: the stack model, with switch, enable, disable, reorder and Vanilla (`[]`). The last stack per viewer goes to localStorage (a convenience only, wrapped in try/catch).
- `provenance.ts`: turns a trace into rows.

### 9.3 Storage (`@threat-command/client/tuning/storage.ts`)

| Path | When | How |
|---|---|---|
| File System Access | Chrome | `showDirectoryPicker` for an overlays folder (handle kept in IndexedDB; permission re-requested per session), or `showOpenFilePicker` / `showSaveFilePicker` per file |
| Fallback | other browsers, or Chrome without a granted folder | `<input type="file" accept=".json" multiple>` to open, `<a download="<id>.json">` to save |
| Dev endpoint | `?dev-data=1` and the server reports `overlays: true` | `GET /__gen/overlays/` (list), `GET` and `PUT /__gen/overlays/<id>.json` |

Every opened file goes through `validateOverlay`. Every save writes `stableJson`.

### 9.4 Dev overlay endpoint (`packages/client/src/dev/overlayStorePlugin.ts`)

The read-only data plugin stays read-only (F19). The write path is a separate plugin with every guard explicit:
- Enabled only for `vite serve` **and** when `GEN_OVERLAY_DIR` is set and is an existing directory. `scripts/game-service.sh` sets it to `$HOME/Library/Application Support/generals-engine/overlays` (created by `deploy-dev.sh`), which is outside the repo, MEGA and the install.
- At startup it **refuses** to run if the real path of the overlays directory is inside `GEN_ZH_DATA`, or the reverse, or inside the repo checkout. The test runs both directions.
- Names: `^[a-z0-9][a-z0-9-]{0,63}\.json$`, resolved with `resolveInside` (the existing helper), no subdirectories.
- Methods: `GET` (list, read) and `PUT` (write). `DELETE` is not provided: reverting is done in the game, and old presets stay on disk.
- `PUT` needs the header `X-Gen-Overlay-Write: 1` and an `Origin` equal to the request host (CSRF guard). The body is at most 256 KB and must pass `validateOverlay` server-side. The write is atomic (temp file + rename); the previous version is kept as `<id>.json.prev`.
- The same host allowlist as the data plugin (loopback plus `GEN_GAME_PUBLIC_HOST`). Tailnet only (no public exposure; the rule of no Cloudflare stands).

### 9.5 Vanilla is one click away

**Vanilla** sends `overlay.apply` with `[]`. If the running game's start stack had restart-only changes (only possible from a file), the click becomes "Restart as Vanilla" (same setup and seed, empty stack). The HUD shows the stack name (`Vanilla` or the active overlay's label) next to the mode.

---

## 10. Forge "export engine overlay"

### 10.1 Where the mapping lives, and how Forge gets it

The map is Zero Hour knowledge → **`@threat-command/importer`, a new sub-entry `@threat-command/importer/forge`** (`src/forge/*`), browser-safe and Node-safe, no `fs`. It imports the importer's own name tables (F17), so condition and enum names are never duplicated.

Forge cannot import TypeScript-source workspace packages from another repo. The options:

| Option | Verdict |
|---|---|
| npm git dependency | npm cannot install a subdirectory of a monorepo |
| `file:../threat_command/...` | breaks Forge's Docker and pilot builds, which have no engine checkout |
| Split `@threat-command/formats` and `@threat-command/importer` into their own repo now | the architecture's stated end state, but a large move mid-build for one export button |
| **Vendored bundle** | **chosen**: `npm run build:forge-bridge` (Vite library mode, the pinned Vite, no new dependency) writes `dist/forge-bridge/gen-forge-bridge.mjs` plus `.d.ts` files plus `VERSION.json {engineCommit, sha256, overlaySchema: "gen.overlay/1", rulesSchemaMajor: 3}`. Forge commits it under `vendor/gen-forge-bridge/`. Principle 6 (pin and vendor), and it keeps the split mechanical later |

Bridge API (P0 freezes the types):

```ts
export interface ForgeChange { objectName: string; attribute: string; iniKey: string; context: string; value: string; defaultValue: string | null }
export interface ForgeProfileInput { id: string; name: string; description?: string | null; changes: readonly ForgeChange[]; exportedAt: string }
export interface RefUse { via: 'weaponSet' | 'armorSet' | 'locomotorSet'; object: string; key: string; slot?: string } | { via: 'other'; from: string /* kind:id */; field: string }
export interface ReferenceIndex { schema: 'gen.ref-index/0'; weapons: Record<string, RefUse[]>; armors: Record<string, RefUse[]>; locomotors: Record<string, RefUse[]> }
export function referenceIndexFromRuleset(rules: RulesDocs): ReferenceIndex;            // used by the game panel too
export function referenceIndexFromArchive(iniBig: Uint8Array): Promise<ReferenceIndex>; // runs the engine's rules import (only: 'rules') over the archive
export function forgeProfileToOverlay(p: ForgeProfileInput, index: ReferenceIndex):
  { overlay: OverlayV1; report: { mapped: number; shared: string[]; cloned: string[]; skipped: { objectName: string; attribute: string; reason: string }[] } };
export { validateOverlay, OVERLAY_SCHEMA } from '@threat-command/packs';
export const BRIDGE_VERSION: string;
```

`referenceIndexFromArchive` uses the engine's real rules pipeline, so "who uses this weapon" has one definition, the importer's typed reference fields. WP-C's first task: confirm `openGameData` and `importPacks({only: 'rules'})` run on a single `INIZH.big` with no base archives, getting the dock bones' null geometry and warnings only **[unverified]**. Fallback if not: a reference scanner over `@threat-command/formats`' INI parser in `forge/references.ts`, checked against `referenceIndexFromRuleset` on the stock install as an independent oracle (real-data test, every weapon's user set equal).

### 10.2 Mapping table (`forge/map.ts`; one test per row)

Forge values are in INI units, which are the ruleset's units (decision M2-D2), so values pass through. Enums go through the importer's name tables. Every row has a literal test.

| Forge attribute | Context | Engine kind · path | Note |
|---|---|---|---|
| buildCost | object | objects · `cost.money` | int |
| buildTime | object | objects · `cost.buildTimeSec` | |
| visionRange | object | objects · `vision.range` | |
| shroudClearingRange | object | objects · `vision.shroudClearRange` | |
| transportSlotCount | object | objects · `transportSlots` | restart-only live; fine at start |
| crushableLevel | object | objects · `crush.crushableLevel` | restart-only live |
| maxSimultaneousOfType | object | objects · `maxSimultaneousOfType` | `DeterminedBySuperweaponRestriction` → `maxSimultaneousBySuperweaponRule` |
| experienceValue, experienceRequired | object | objects · `experience.value`, `.required` | Forge's stored shape (one number or four tokens) is **[unverified]**: four tokens → `set` the tuple; one number → `set` all four? WP-C checks Forge's extractor and reports |
| maxHealth, initialHealth | `body:<class>:<tag>` | objects · `components[key=<tag>].config.maxHealth` | newObjects live |
| powerOutput | object | objects · `energy.production` | [verify key] restart-only live |
| primaryDamage | `weapon:<W>:<SLOT>:Conditions=<expr>` | weapons `zh.<W>` · `damage.primary` | clone rule 10.3 |
| primaryDamageRadius | weapon | `damage.primaryRadius` | |
| attackRange | weapon | `range` | |
| delayBetweenShots | weapon | `delayBetweenShotsMs.min` **and** `.max` | Forge writes one value; its `.big` export writes `DelayBetweenShots = v`, so min = max = v |
| clipSize | weapon | `clipSize` | |
| clipReloadTime | weapon | `clipReloadMs`, or `autoReloadWhenIdleMs` when `iniKey` is `AutoReloadWhenIdle` | |
| weaponSpeed | weapon | `projectileSpeed` | `LaserSpeed` → skipped (no native field) |
| damageType | weapon | `damage.type` | names table |
| scatterRadiusVsInfantry | weapon [verify context] | `scatter.vsInfantry` | |
| speed, speedDamaged, turnRate, turnRateDamaged, acceleration, accelerationDamaged, braking, minTurnSpeed | `locomotor:<L>:<SET_cond>` | locomotors `zh.<L>` · `speed`, `speedDamaged`, `turnRateDegPerSec`, `turnRateDamagedDegPerSec`, `acceleration`, `accelerationDamaged`, `braking`, `minTurnSpeed` | clone rule; Forge mirrors to every locomotor of the unit at the condition (F14) |
| stealthDelay, detectionRange | `behavior:<class>:<tag>` | objects · `components[key=<tag>].config.<field>` of `stealth` / `stealthDetector` (v3 descriptors) | [verify field names] |
| everything else in F15 (neverHeal, alwaysHeal, supplyIncomeRate, powerRequirement, garrisonCapacity, superweaponCooldown, abilityCooldown, upgradeEffectiveness, armorModifiers, veterancyBonuses, volleySize, projectileCollidesWith, deathType, scanRate) | | **skipped with a reason** in `report.skipped` until a row exists | never dropped silently; Forge shows the list |

Weapon-set conditions: Forge `Conditions=None` → set key `""`. Otherwise split on spaces, map each through `WEAPON_SET_CONDITIONS`, sort, join with `+`. The `SLOT` (`PRIMARY` …) maps to lower case. Locomotor `SET_NORMAL` maps to `normal` (the locomotor set names table).

### 10.3 The clone rule (`forge/export.ts`)

For each shared kind (weapons, locomotors; armour edits are not exported by Forge today):

1. Group the profile's changes by target id `X` (the `<W>` or `<L>` of the context). Let `U` = the set of `(object, set key, slot)` triples whose Forge context names `X`. Let `uses(X)` = the index's uses of `X`.
2. **Patch the shared entry `X`** only if **all** of these hold:
   - `uses(X)` has no `via: 'other'` entry (OCL `fireWeapon`, death weapons, crash weapons, projectile detonation …);
   - the set of weapon-set triples in `uses(X)` equals `U`;
   - every triple in `U` has the same set of changed attributes;
   - and for each attribute, the same value.
3. **Otherwise clone:** for each object in `U`, emit `clone ov.<X>_MOD_<Object> from zh.<X>`, the attribute patches on the clone, and the ref `set` for that object's `(key, slot)`. For locomotors, every ref at the condition is cloned and patched, and the whole `locomotorSets[set=<s>].refs` list is set with the clones in place.
4. Object and body contexts are direct patches on `zh.<Object>`.
5. Ops are always `set` with Forge's value: Forge's values are absolute, and its `.big` export writes absolute values.

**Semantics:** the result equals Forge's per-unit `.big` export semantics in every case. Sharing is only a compaction, taken when it is provably the same. The real-data equivalence test is AC5.3.

### 10.4 Profiles ↔ overlays

One profile maps to one overlay file. `id` = the profile name slugged (`^[a-z0-9-]`), `label` = the profile name, `description` = the profile description, `source` = `{tool: 'generals-forge', ref: <profile id>, exportedAt}`, `targets` = `{pack: 'zh-rules', schema: '^<bridge rulesSchemaMajor>'}`. Importing an overlay back into Forge as a profile (so in-game presets reach Forge) is **not** in M7 (section 16, item 3).

### 10.5 Forge work package shape (in Forge's repo)

- Worktree: a `git worktree add` of the mod project on branch `feat/engine-overlay-export`.
- `packages/tooling/src/engineOverlay.ts`: reads a profile, its `profile_changes` joined to `unit_attributes` (iniKey, context, default) and `units.object_name`; builds the index from `source_files/INIZH.big` (cached per file hash); calls the bridge.
- `GET /api/export/overlay?profileId=` (Node runtime) returns the overlay JSON with `Content-Disposition: attachment; filename=<id>.json`, plus `report` in a header or a sibling `?report=1`. An "Export engine overlay" button sits beside "Export .big" in the export screen and the top header, with a dialog listing `report.skipped`.
- **Tests on Forge's real data model:** a temporary SQLite DB created with Forge's own `CREATE_TABLES_SQL`, filled by Forge's own extractor (`extractionService`) over (a) a synthetic INI fixture in CI and (b) `source_files/INIZH.big` locally (skipped when absent), then `addProfileChanges` with real attribute rows. Assertions: the route returns a valid `gen.overlay/1`; clone versus shared on a weapon with 1 of N users; a locomotor mirror; skipped attributes reported; vendored bundle sha matches `VERSION.json`.
- Docs: Forge `docs/LAST_CHAT.md`, `docs/TASKS.md`, a short `docs/ENGINE_OVERLAY_EXPORT.md`. Commit on the local branch. **Do not push, do not open a PR, no deploy, no change on pilot** (M7-S2).

---

## 11. Gate scenarios and tests

### 11.1 Scenario files (WP-A)

Each description carries the independent arithmetic of its expectations (scenario format rule).

| File | Ruleset | What | Prediction basis |
|---|---|---|---|
| `synthetic/m7-cost-base.json`, `m7-cost-overlay.json` | `fixture:base` | a factory with fixed cash queues N tanks; the overlay lowers `fx` tank cost | completed count = floor(cash / cost); finish tick from `calcTimeToBuild` vectors |
| `synthetic/m7-range-base.json`, `m7-range-overlay.json` | `fixture:mini` (plus an immobile shooter fixture template if needed) | an immobile shooter is ordered to attack a target at d, with R < d ≤ 1.15R | base: 0 `weaponFired`; overlay: ≥ 1 and target damaged |
| `synthetic/m7-live-damage.json` | `fixture:mini` | fx.Crusader vs an unarmed target; `overlay.apply` ×2 damage at tick T | kill tick computed from delay ticks, damage, armour and health; hashes for ticks < T equal `m7-live-damage-base` |
| `synthetic/m7-live-revert.json` | `fixture:mini` | apply at T, apply `[]` at T | hashes identical to the base run |
| `synthetic/m7-live-clone.json` | `fixture:mini` | two templates share a gun; "only this unit" clone live at T | one template's damage changes, the other's does not (health checks) |
| `zh/m7-crusader-cost.json` (with `content/overlays/m7-gate.json`) | `zh-rules` | USA war factory, $2,700, queue 4 Crusaders | 3 versus 4 completed by tick N (cost 900 versus 675; 10 s = 300 frames each with power, from the economy vectors) |
| `zh/m7-tomahawk-range.json` | `zh-rules` | Tomahawk versus a structure at 380 | base: no hit in the window; overlay range 402.5: hit. If the Tomahawk must move in, the prediction is the first-shot tick difference = 0.15 × 350 / speed per tick, read from the pack in the description |
| `zh/m7-live-damage.json` | `zh-rules` | Crusader versus an unarmed structure, gun damage ×1.5 live at T | kill tick from `zh.CrusaderTankGun` 60 → 90, delay 60 ticks, the structure's armour and health read from the pack |
| `zh/m7-forge.json` | `zh-rules` | the Forge sample overlay (from WP-C, committed as `content/overlays/m7-forge-sample.json`) pre-compile | its three changes visible through `object` / `health` / `interval` checks |

Revert is proven on every pair: the `-base` file has the golden hashes, and a test runs the overlay file with its overlay removed and requires the same hashes and content hash (`tests/scenario/m7Revert.test.ts`).

### 11.2 Browser gate (phase 2, Agent Brave, QA port 7120–7139)

1. `?scenario=synthetic/m7-live-damage`: the final hash equals headless.
2. A real-data skirmish: pause, select a Crusader, open the panel, set primary damage to 90 "only this unit", apply, resume. Two consecutive hits on a target show the change (inspect health deltas). A GLA Light Tank's gun row still shows 60.
3. Save through the dev endpoint, reload, open, apply: the same values. Repeat with the download fallback (Chrome with `showSaveFilePicker` disabled through a query flag `?fsa=0`).
4. Open the Forge sample overlay file, apply live: Crusader cost 700 shows on the control bar button; the Tomahawk's range ring (debug F-key) grows.
5. **Vanilla**: every changed row shows the base value, and the HUD says Vanilla.
Every tab claimed is closed; screenshots go in the worktree's `.scratch/m7/`.

### 11.3 Unit and property tests (by package, named)

- **packs:** path grammar (escapes, empty key, multi-key), targets ranges, every error code, ops and rounding, stacking order, copy-on-write (base frozen), clone effective-copy and reuse, `dangling-ref`, `migrateOverlay` identity.
- **sim:** one test per live-registry row; incremental equals full compile (property, 200 random catalogue edits, seeded); two-worlds isolation; `overlayNotLive`, `overlaysDisabled`, `overlayNotAllowed`; live hash bytes only when the diff is non-empty; replay of a log containing `overlay.apply` gives equal hashes (`logToScenarioCommands` round trip).
- **client:** catalogue ↔ registry consistency; edit, replace and reset; "only this unit" emits clone, ref and patch once; Vanilla sends `[]`; storage fallback; endpoint guards.
- **importer/forge:** one test per mapping row; clone rule cases (1 of N, all N equal, all N different values, N with an OCL use, a non-None condition, a locomotor mirror); real-data equivalence (AC5.3) and index-versus-ruleset oracle.

---

## 12. Cross-cutting concerns

| Concern | Design |
|---|---|
| Ports | none new. Game 7110 / 7111 (existing; still to be added to `infra/port-registry.json`, an open M5 task), agent QA 7120–7139 |
| Secrets | none (no Infisical entry); the Forge export needs none |
| Auth | none in the game (decision M4-D12). The dev write endpoint is gated by opt-in env, a host allowlist, a CSRF header plus an origin check, and tailnet-only access. Forge's existing auth wraps its new route like its other export routes [WP-C verifies the route sits behind Forge's session check] |
| LLM | none |
| Deploy | dev only: `scripts/deploy-dev.sh` (creates the overlays directory, restarts `com.dev.threat-command-game` through its `--restart-only` path). No prod deploy for the game (it has none). Forge: a local branch, not pushed, no deploy |
| Observability | `overlayApplied` events in the event log; scenario results gain `liveContent: [{tick, stackHash, liveDiffHash}]`; the worker posts apply timing in `stats`; the panel shows issues verbatim (code and path) |
| Performance | incremental compile; preview per template; target ≤ 500 ms per live apply on stock, measured in phase 2 |
| Security of data | overlays hold ids and solar.io's numbers, never EA data. The gate fixtures in `content/overlays/` are committed (like the roster file); solar.io's own presets stay in `GEN_OVERLAY_DIR` |

---

## 13. Work packages

Three coders after phase 0, on the files of 5.2. Merge early, each with a first vertical slice: **A** pre-compile `applyOverlays` (set, add, mul on objects and weapons) wired into the host and the runner, so B and C have a real applier on day one; **B** the catalogue plus a read-only panel showing base values for the selected unit; **C** the mapping rows for object and weapon contexts plus `forgeProfileToOverlay` on synthetic input. **B goes to the `designer` seat** (UI work, per the standing routing rule); A and C to `coder`.

### Phase 0: contracts and stubs (orchestrator or one coder, ≈ 2)

0. **M6 check:** the M6 phase 2 integration merge is in `main`; every synthetic and zh scenario passes (`GEN_REAL_REQUIRED=1`). Anything missing is finished first.
1. `@threat-command/packs`: `overlay.ts` (types, codes, `OVERLAY_SCHEMA`), `overlayPath.ts` (parser, `OVERLAY_ARRAY_KEYS`, `OVERLAY_REF_FIELDS`), `overlayTargets.ts`, with their tests (real: everyone codes against the exact grammar); stubs for `validateOverlay`, `applyOverlays`, `migrateOverlay` and `stackHash` that throw `not implemented (M7 WP-A)`; exports from `.` and `./sim`.
2. `gen.scenario/3` types and validator (the `overlays` field and the `overlay.apply` command); `docs/formats/scenario.md` "Version 3".
3. `contracts.ts`: the `overlay.apply` command; the four rejection reasons; `SimConfig.live`; `Component.onContentChanged?`; `World.contentState()`; the `overlayApplied` event; a stub handler that refuses `overlaysDisabled`. `EngineParts.prepare?` (set by `realParts`).
4. `protocol.ts`: `SimSetup.overlays?`; `ToSim` `tuning.describe` / `tuning.preview`; `FromSim` `tuning` / `tuningPreview`; `simHost.ts` delegates to a `tuningHost.ts` stub; one mount line in `app.ts` and a "Tuning" button in `hud.ts` that open `tuningPanel.ts` (a stub).
5. `@threat-command/importer` `"./forge"` export with the bridge types and stubs; `scripts/build-forge-bridge.mjs` producing the bundle from the stub (the pipeline proven).
6. `docs/formats/overlay.md` (section 6 of this plan), stub `docs/components/live-content.md` and `docs/formats/forge-bridge.md`, decisions entries (section 15), this plan as `docs/plans/milestone-7.md`, `TASKS.md` M7 block.
7. `content/overlays/m7-gate.json` (Crusader cost 675, Tomahawk range ×1.15) and synthetic overlays under `packages/sim/tests/fixtures/overlays/`.

Done condition:
```bash
npm run typecheck && npx vitest run packages/packs packages/sim apps/game --reporter=json --outputFile=.scratch/m7-p0.json \
 && node scripts/assert-test-count.mjs .scratch/m7-p0.json <count at P0 start + 40> \
 && npm run scenario -- packages/sim/scenarios/synthetic \
 && GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS" \
 && npx vite build apps/game --logLevel error && node scripts/build-forge-bridge.mjs --check
```
No golden hash may change in phase 0 (none of the additions writes hash bytes).

### WP-A: overlay engine and live content (`coder`, ≈ 12)

Scope: `validateOverlay`, `applyOverlays` with trace, `migrateOverlay`, `stackHash`, the JSON Schema (rendered from the same tables, checked by `schemaSync.test.ts`); pre-compile wiring in `SimHost.contentFor` (one call; the orchestrator allows this one line in a P0-owned file) and in the runner and CLI; `content/live.ts`, `liveFields.ts`, incremental compile, in-place update, the `onContentChanged` hooks in weapons, locomotion and armour, `Weapon.rebindDef`, `Locomotor.rebind`; the live hash rule; the m7 scenarios; `npm run overlay`; `docs/components/live-content.md`, `docs/formats/overlay.md` refinements.

Acceptance: AC1.1–1.4, AC2.1–2.4, AC3.1–3.3 headless.

Done condition:
```bash
npm run typecheck && npx vitest run packages/packs packages/sim --reporter=json --outputFile=.scratch/m7a.json \
 && node scripts/assert-test-count.mjs .scratch/m7a.json <P0 count + 90> \
 && npm run scenario -- packages/sim/scenarios/synthetic \
 && GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS" \
 && GEN_REAL_REQUIRED=1 GEN_ZH_DATA="$GEN_ZH_DATA" npx vitest run packages/packs/tests/overlay.real.test.ts
```

Mutations (each must make the named test fail; report each):
| # | Mutation | Test that fails |
|---|---|---|
| A1 | `mul` computes `+` | `overlay.apply › mul scales range (350 → 402.5)` |
| A2 | stack applied in reverse | `overlay.stack › later set wins; set then mul gives 770` |
| A3 | selector picks index 0 | `overlay.path › weaponSets[key=playerUpgrade] patches the second set` (fixture where the default set is not first) |
| A4 | no rounding on int fields | `overlay.apply › mul on cost.money rounds half away from zero (905 × 1.1 → 996)` |
| A5 | `targetsMatch` always true | `overlay.targets › ^2 is refused on a gen.rules/3 ruleset` |
| A6 | clone copies the base, not the effective entry | `overlay.clone › clone after mul carries the earlier change` |
| A7 | live update replaces the map entry instead of assigning in place | `live › an existing fx.Crusader fires with the new damage` |
| A8 | locomotion hook removed | `live › an existing tank moves at the new speed` |
| A9 | `rebindDef` resets ammo | `live › ref swap keeps the clip and reload state` |
| A10 | live hash bytes written unconditionally | `m7-live-revert › apply then revert keeps the base hashes` (and every golden scenario) |
| A11 | content shared between worlds | `live › an overlay in one world leaves a second world unchanged` |
| A12 | restart-only field accepted | `live › a geometry change is refused overlayNotLive` |
| A13 | error path loses its selector | `overlay.validate › errors name the full path` (literal string) |
| A14 | incremental compile skips `prepare` | `live › incremental compile equals full compile (property)` |

### WP-B: in-game balance panel (`designer`, ≈ 11)

Scope: `@threat-command/client/tuning/*` (catalogue, model, presets, provenance, storage), `overlayStorePlugin.ts`, `tuningPanel.ts`, `tuningHost.ts` (describe and preview over WP-A's applier, plus `referenceIndexFromRuleset` from WP-C's first merge, with a local fallback count until then), the plugin wiring, the `GEN_OVERLAY_DIR` service variable and `deploy-dev.sh` directory creation, the panel styles, tests. Browser walkthrough on a QA port.

Acceptance: AC4.1–4.4 (on `?fixture=skirmish` in CI terms, on real data in the walkthrough).

Done condition:
```bash
npm run typecheck && npx vitest run packages/client apps/game --reporter=json --outputFile=.scratch/m7b.json \
 && node scripts/assert-test-count.mjs .scratch/m7b.json <P0 count + 60> \
 && npx vite build apps/game --logLevel error
# plus the Agent Brave walkthrough of 11.2 steps 2, 3 and 5 on port 712x, with screenshots in .scratch/m7/
```

Mutations:
| # | Mutation | Test that fails |
|---|---|---|
| B1 | a second edit appends a patch | `tuning.model › a second edit replaces the patch` |
| B2 | Vanilla sends the current stack | `tuning.presets › Vanilla sends an empty stack` |
| B3 | the store accepts `..` or subdirectories | `overlayStore › refuses a path escape` |
| B4 | the store allows an overlays directory inside `GEN_ZH_DATA` | `overlayStore › refuses to start inside the install (both directions)` |
| B5 | `PUT` without the write header is accepted | `overlayStore › a PUT without X-Gen-Overlay-Write is 403` |
| B6 | no fallback when `showSaveFilePicker` is missing | `tuning.storage › save falls back to a download` |
| B7 | default scope is "all users" | `tuning.model › a shared weapon edit defaults to this unit only (clone, ref, patch)` |
| B8 | provenance drops an overlay step | `tuning.provenance › rows list base, each overlay and the result` |
| B9 | the catalogue offers a restart-only field | `tuning.catalog › every row is live or newObjects in the sim registry` |

### WP-C: Forge bridge and Forge export (`coder`, ≈ 9: engine 5, Forge 4)

Scope, engine: `forge/map.ts` (10.2), `forge/references.ts` (both index builders; the single-archive check first), `forge/export.ts` (10.3), the bundle script, `docs/formats/forge-bridge.md`, tests including the real-data equivalence and the index oracle. Then Forge, in its own worktree branch (10.5): vendored bundle, tooling, route, button, tests, docs, committed on the local branch (not pushed, no PR). Produces `content/overlays/m7-forge-sample.json` for WP-A's `zh/m7-forge` scenario.

Acceptance: AC5.1–5.3; AC5.4 in phase 2.

Done condition (engine):
```bash
npm run typecheck && npx vitest run packages/importer/tests/forge --reporter=json --outputFile=.scratch/m7c.json \
 && node scripts/assert-test-count.mjs .scratch/m7c.json 40 \
 && GEN_REAL_REQUIRED=1 GEN_ZH_DATA="$GEN_ZH_DATA" npx vitest run packages/importer/tests/realdata/forge.real.test.ts \
 && node scripts/build-forge-bridge.mjs && node scripts/build-forge-bridge.mjs --check
```
Done condition (Forge worktree):
```bash
npm run build:packages && npx vitest run packages/tooling apps/web/src/lib/export-overlay.test.ts \
 && npm run build:web   # local branch only: no push, no PR (M7-S2)
```

Mutations:
| # | Mutation | Test that fails |
|---|---|---|
| C1 | the shared rule ignores `via: 'other'` uses | `forge.export › a weapon an OCL fires is cloned, never patched shared` |
| C2 | shared when only some users changed | `forge.export › two of three users changed: clones` |
| C3 | shared when values differ | `forge.export › all users changed to different values: clones` |
| C4 | conditions mapping drops non-None | `forge.map › a PLAYER_UPGRADE context patches set key playerUpgrade` |
| C5 | locomotor mirror missing | `forge.export › every locomotor at the condition is cloned` |
| C6 | an unmapped attribute is dropped silently | `forge.export › unsupported attributes are reported` |
| C7 | `delayBetweenShots` sets only `min` | `forge.map › delayBetweenShots sets min and max` |
| C8 | (Forge) route skips validation | `export-overlay › the route returns a valid gen.overlay/1` |
| C9 | (Forge) vendored file edited | `vendor › bundle sha matches VERSION.json` |

### Phase 2: integration (orchestrator plus one coder, ≈ 2)

Merge A first, then C's engine half, then B. Run every scenario headless and record the m7 hashes once; run the browser gate (11.2, all five steps) with Agent Brave; measure the live apply time (AC2.5); confirm `?scenario=synthetic/m7-live-damage` gives the same hash in Chrome; reconcile `TASKS.md`, `PROJECT_STATUS.md` and `LAST_CHAT.md` after merging. Forge: the local branch name and commit go in `TASKS.md` for solar.io; it is not pushed, merged or deployed by agents.

### 13.6 Order and parallelism

```
(now, in parallel with M6 phase 2)  C engine half (new files only) ──┐   C Forge half (other repo) ──────────────┐
M6 phase 2 merge ─> P0 ─┬─> A slice 1 (pre-compile applier) ─merge─> A live content ─merge──────────────────────┼─> phase 2: gate in Chrome,
                        ├─> B slice 1 (catalogue, read-only panel) ─merge─> edits, storage, presets, Vanilla ──┤   Forge sample live, docs
                        └─> C merge of the engine half (bridge on the frozen P0 types) ────────────────────────┘
```

C may start its engine half before phase 0 if it writes only `packages/importer/src/forge/**` and its tests, and codes against the API in 10.1. P0 then lands the same types (the orchestrator reconciles). Rollback: each package reverts as one merge. Overlays are a new format; pre-compile with an empty stack is today's path; `overlay.apply` is refused when `live` is absent.

---

## 14. Risks and trade-offs

| Risk | Impact | Likelihood | Response |
|---|---|---|---|
| A derived cache of a live field is missed | a live edit silently not applied to existing units | medium | the registry is a whitelist; one named "existing object picks it up" test per row; the A7 to A9 mutations |
| In-place updates leak across worlds sharing content (tests, the CLI running many scenarios) | wrong results elsewhere | medium | the `live` ⇒ private compile rule plus the A11 test |
| Incremental compile differs from a full compile (for example `prepare` side effects) | divergent replays | low | the property test (A14); a full compile fallback flag for debugging |
| Hash policy breaks goldens | mass re-record | low | live bytes only for a non-empty diff (A10) |
| Forge's `INIZH.big` is not stock, or not alone enough for the rules import | the wrong user index, so wrong clone decisions | medium | the single-archive check first; the fallback scanner plus the oracle test; a conservative rule (clone when unsure) keeps semantics right regardless |
| A vendored bundle drifts from the engine | Forge emits stale paths | medium | `VERSION.json` carries the engine commit and the overlay schema; the game validates every opened file; `targets` plus `migrateOverlay` |
| The live apply hitch on stock is larger than 500 ms | a stutter on Apply | low | applies while paused; incremental compile; measured in phase 2 |
| The panel's "only this unit" proliferates clones | cluttered overlays | low | deterministic clone ids, reused across edits and editors (`clone-reused`) |

**Alternatives considered**
- *Live apply by content-handle indirection* (every reader through `world.content`): cleaner in principle, but about 35 files churn and the per-object rebinds are still needed. Rejected for M7; the in-place module (`content/live.ts`) is the single place to change if that is ever wanted.
- *Live apply by replay from tick 0 with the new content:* wrong semantics (the change would have held all game), and slow. Rejected.
- *Overlay patches compiled sim fields (ticks, radians):* would leak sim units into a file format and break across compiler changes. Rejected; overlays stay in ruleset units (6.4).
- *Index-based array paths:* break on re-import order changes. Rejected (architecture rule).
- *Forge decides sharing from its own DB:* Forge tracks one weapon per unit and none of the non-weapon-set uses (F14). Rejected in favour of the engine's reference graph.

---

## 15. Decisions

### For the orchestrator (recommendations; record in `docs/decisions.md`)

- **M7-D1** `gen.overlay/1` as in section 6: `kind` is required; ops `set`, `add`, `mul`, `clone`, no `remove` in v1; key-addressed arrays from a fixed table; integer rounding half away from zero; all-or-nothing stacks; `ov.` clone ids.
- **M7-D2** Pre-compile application is the default path; live application is the `overlay.apply` command carrying the full stack, applied in tick step 1.
- **M7-D3** Live updates happen in place with `onContentChanged` rebinds and a whitelist registry; worlds with `live` own their content.
- **M7-D4** Live hash bytes are written only for a non-empty diff from the start content.
- **M7-D5** The Forge mapping lives in `@threat-command/importer/forge` and reaches Forge as a vendored Vite library bundle with `VERSION.json`.
- **M7-D6** Clone-or-share is decided against the engine's reference index; any non-weapon-set use forces a clone.
- **M7-D7** The dev write endpoint is a separate opt-in plugin (`GEN_OVERLAY_DIR`); the data plugin stays read-only.
- **M7-D8** Body `maxHealth` changes are `newObjects` live (EA's behaviour); the panel says "new units".

### For solar.io (defaults taken so the build continues; each reversible)

- **M7-S1 Default scope of an in-game edit to a shared weapon:** "only this unit" (Forge's semantics), because 141 of 218 weapons are shared and the Crusader's gun is also the GLA Light Tank's. The alternative is "all users". This changes only one default in the panel model.
- **M7-S2 The Forge branch (changed by solar.io from the plan's first draft):** the branch adds a vendored engine bundle (about a few hundred KB [est]) and an export route to the production Forge app. It stays a local branch: agents do not push it and do not open a PR; pushing, merging and deploying are solar.io's.
- **M7-S3 Where personal presets live:** `~/Library/Application Support/generals-engine/overlays` on crichton (not in the repo or MEGA). Only the gate fixtures are committed.

Nothing in M7 is blocked on solar.io.

---

## 16. Beyond M7: what remains for a "complete" game

Sizing: M5 (≈ 89 est.) took about 4 h 50 min of wall clock from plan to gate, and M6 (≈ 103 est.) about 4 hours to its integration (git log, 2026-10-19). Throughput is therefore ≈ 20 estimated agent-days per wall-clock hour with four coders, plus solar.io's checks, which are the real pacing items. Sizes are relative [est].

| Order | Item | Size [est] | Wall clock [est] | Notes |
|---|---|---|---|---|
| 0 | M6 close-out: phase 2 integration, the Normal-AI side-by-side, solar.io's feel check, the follow-ups (China radar at start, blank first `?scenario=` load) | ≈ 3 | < 1 h | in progress now |
| 1 | **M7** (this plan) | ≈ 36 | 2–3 h | |
| 2 | **M6b, full USA and China roster:** sciences and promotions, special power framework and powers, airborne powers, superweapons, stealth, garrisons and civilians, Strategy Center, remaining units (drones, point defence, deploy styles), mines, AI completion | ≈ 112–122 | 6–7 h | the M6 plan's section 16 items 1–11 |
| 3 | **Bridges and roads (M3b)** plus scorch decals: rendering and the sim's bridge layer (21 of 64 skirmish maps have bridges; Winding River has no ground route without them) | ≈ 8–10 | ≈ 0.5 h | M6b item 12; also unblocks map choice |
| 4 | **M8, first custom unit (Drone Operator):** needs M6b's general `slaved` and spawn modes (principle: general mechanisms) | ≈ 15–20 | ≈ 1 h | the architecture's milestone 8; art is solar.io's loop |
| 5 | **GLA faction and the generals' sub-factions** (Zero Hour skirmish has 12 playable sides): the remaining ≈ 79 module types, GLA AI scripts, the general-specific units | ≈ 110–130 | 6–7 h | M2 sizing: ≈ 281 agent-days for all rules modules versus ≈ 197 for USA and China; not in `TASKS.md` today, and it should be |
| 6 | **Look pass:** particle systems and FX lists, debris, shadows, water reflections and sky, tread, wheel and turret procedural motion, muzzle flashes when firing | ≈ 30–40 | ≈ 2 h | architecture risk "particle systems and FX carry much of the look"; known gaps in `TASKS.md` |
| 7 | **Original `.wnd` UI:** `ControlBar.wnd` layout (≈ 4–6, decision M5-S2) plus the shell menus from `WindowZH.big.bak` | ≈ 10–12 | < 1 h | stock window archive rule already noted |
| 8 | **Music:** `Music.ini` playlists, shell and in-game tracks, volume (the audio pipeline exists, M6-D6) | ≈ 2 | minutes | |
| 9 | Overlay import into Forge (in-game presets → Forge profiles), and the open question "Forge reads packs directly" | ≈ 4–6 | < 0.5 h | the architecture revisits this after M7 |
| — | **Campaign** (map scripting and the script engine): non-goal v1; ≈ 40–60 if ever wanted | — | — | |
| — | **Multiplayer** (lockstep over the existing deterministic sim): non-goal v1; ≈ 20–30 plus hosting | — | — | |

Rough total to "complete for solar.io's purposes" (items 1–8): ≈ 330–380 estimated agent-days, about 18–22 hours of agent wall clock. The pacing items are solar.io's side-by-side and feel checks per milestone, and art for M8.

---

## 17. Open questions (none blocking)

1. Forge's `experienceValue` and `experienceRequired` storage shape (one number or four tokens): WP-C reads Forge's extractor and decides the mapping (10.2).
2. Whether vision refreshes the shroud-clear range of a standing object on every update or only at creation: WP-A's live test settles whether `vision.*` is `live` or `newObjects`.
3. Whether the engine's rules import runs on `INIZH.big` alone (10.1): WP-C's first task; the fallback is designed.
4. Whether Forge's `/api/export/*` routes sit behind its session check: WP-C matches whatever the `.big` export does.
5. The architecture doc's Forge row "`modified_data` / `original_data`" is out of date (F13); phase 0 corrects the wording.

---

## 18. Architecture verdict

**Safe to start with caveats.**

The design rests on verified code paths:
- weapons are read through their definition objects and looked up by id;
- locomotors copy their definition at creation;
- production reads cost and build time from the template;
- the `FIELDS` tables and component descriptors type every patchable field;
- the stock data confirms the gate ids and values, and that weapons are widely shared.

The format is small and fully specified, and the three packages own disjoint files with merge-early slices. Liveness is a whitelist with a test per row, so a forgotten cache fails a named test instead of shipping silently.

Caveats:
- Phase 0 must wait for M6's phase 2 merge (only WP-C's new-file engine half and the Forge branch may start earlier).
- Two read sites (vision refresh, the experience read) are unverified and are settled by their live tests.
- The single-archive rules import for Forge's reference index is unverified; it has a designed fallback, and its oracle test catches a wrong index.
