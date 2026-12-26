# Live content: `overlay.apply`, the live-field registry and `onContentChanged` (`docs/components/live-content.md`)

**Owner:** Milestone 7 WP-A · **Plan:** `docs/plans/milestone-7.md` sections 7.2 and 7.3 · **Decisions:** M7-D2, D3, D4, D8 · **Format:** `docs/formats/overlay.md`
**Code:** `packages/sim/src/commands/overlay.ts` (the handler), `content/live.ts` (plan, diff, apply, per-world state), `content/liveFields.ts` (the registry), `content/overlays.ts` (adapters, `overlayRuleset`, `formatTrace`),
`core/world.ts` (the hash rule, `contentState`, the content claim), the hooks in `combat/{weaponSet,weapon,body,experience}.ts` and `move/{locomotion,locomotor}.ts`, and the runner (`scenario/run.ts`).

## What it does

A running game changes its compiled content from a tuning overlay stack: weapons hit harder, a tank is cheaper, a unit moves faster. The command carries the whole desired stack, so applying
the empty stack is "Vanilla" and applying the same stack twice changes nothing. Existing objects see the new values because the sim updates the compiled definitions **in place**, the way EA's
live template pointers do.

## The command

`{ type: 'overlay.apply'; player; stack: readonly OverlayV1[] }` (`contracts.ts`). It goes through the command queue, so it is logged like any command and a scenario or a replay carries it
(`logToScenarioCommands` writes `{ tick, player, type: 'overlay.apply', stack }`, no `objects`; a test replays a run from its own log and gets the same hashes). It runs in tick step 1.
Pause UX: a command enqueued while paused applies on the next tick.

Refusals, each a `commandRejected` event with `objects: []` and, where noted, a `detail`:

| Order | Reason | When | Detail |
|---|---|---|---|
| 1 | `overlayNotAllowed` | the source is `ai`: a controller never tunes (checked before anything else) | |
| 2 | `unknownPlayer` | the commanding player does not exist | |
| 3 | `overlaysDisabled` | the world has no `SimConfig.live` | |
| 4 | `overlayInvalid` | `applyOverlays` failed | `{ issues }` (the errors, full paths) |
| 5 | `overlayNotLive` | a changed leaf is `restart` in the registry, or the stack adds an object | `{ notLive: OverlayChange[] }` (the restart-only changes; `path: ''` is a cloned object); nothing changes |

On success: the event `overlayApplied { stackHash, changed, live, newObjects }` (`changed` counts changed leaves; a clone is one leaf) and `world.contentState()` moves.

## World contract

`SimConfig.live?: { ruleset: RulesetInput; startStack?: OverlayV1[]; prepare(content): SimContent }`.

- **`ruleset` is the STOCK ruleset, `startStack` the pre-compile overlays the content was compiled with** (WP-A clarified phase 0's wording, and added `startStack`, additive). A stack carried by
  `overlay.apply` is a FULL stack over `ruleset`, so `[]` is Vanilla also in a game that started with overlays (decision M7-D2: "the command carries the whole desired stack"). With no start stack
  `ruleset` is exactly the ruleset the content was compiled from, as phase 0 wrote it.
- **The live diff is measured from where the world started** (the start ruleset with `startStack` applied), so applying the start stack again changes nothing, and Vanilla in a game that started with overlays differs from its start by
  the start stack's leaves. If some of them are restart-only, `[]` is refused `overlayNotLive` and the panel offers "Restart as Vanilla" (plan 9.5).
- With `live` set the world owns a **private** compile: the caller passes content compiled for this world alone (the host compiles per `init`; the runner compiles per run when a scenario has `overlays` or an
  `overlay.apply` command). **Content may be shared between worlds only when neither has `live`**, and `createWorld` enforces it: the compiled maps (or, for hand-built content, the template list) are claimed, and a second
  world over the same content throws if either has `live`, in both orders.
- `prepare` is `EngineParts.prepare` (`withEngineComponents` for the real parts, the identity for stand-in parts). `World.live` returns the config or `null`; `World.contentState()` returns
  `{ startContentHash, stackHash, liveDiffHash, applies }` (`stackHash` is null before the first apply, `liveDiffHash` null while the live diff is empty).

## Behaviour

1. `applyOverlays(stock, stack)` (pure, shared with the worker's preview as `planStack`). The stock docs come from `rulesetInputToDocs(live.ruleset)`, built on the first apply; the start docs from `startStack`.
2. **Diff and classify.** `diffRules` lists the leaves of the effective ruleset that differ from the START ruleset, over the entries either stack touched: `(kind, entry, path, value)`, records descended by key, arrays in the
   key table descended by selector, any other array a leaf as a whole, a clone one leaf with path `''`. `classifyLeaf` gives each its class from the registry. Any `restart` leaf refuses the whole command.
3. **Incremental compile**, only of the entries that differ from the world's current state (the last accepted stack's, or the start stack's): `compileWeapon`, `compileArmor`, `compileLocomotor`; for an object `compileTemplate(entry,
   sameIndex)` then `live.prepare` (so the parts' added components follow the overlay). A property test checks the result against a full compile of the same stack, 200 random catalogue edits (templates, weapons, armours, locomotors, deep-equal).
4. **Update in place**, keeping identity: `Object.assign` on the old `WeaponDef` / `ArmorDef` / `LocomotorDef` (removed keys deleted); a clone id is inserted into the same `Map` that combat captured; a template's
   `cost`, `visionRange`, `shroudClearRange`, `experience`, `weaponSets`, `armorSets`, `locomotorSets` and `components` are assigned (`index`, `kinds`, `geometry` and `layer` never change live). A clone the new stack no longer carries is removed AFTER the rebind.
5. **Rebind**, `Component.onContentChanged?(ctx, change)` on every live object, ascending id, each component in module order, `change = { weapons, armors, locomotors, templates }` (id sets):
   - `weapons` (`Weapons.onContentChanged`): takes the template's new weapon config and, for each weapon of the current set whose definition object changed or was edited, `Weapon.rebindDef(def)`. **Ammo, the fire gate, the barrel and
     the target counters stay**; only a change between an unlimited and a limited clip touches the count (a shrunk clip keeps its rounds until the next reload, so a revert finds them as it left them). No wake: the schedule is unchanged
     and a wake writes hash bytes an apply-then-revert must not leave.
   - `locomotion`: re-derives `locomotorFromContent` for the object's sets from its CURRENT template and gives each to its `Locomotor.rebind(def)` (velocity, caps, braking state and the instance height stay); a set whose number of
     locomotors changed is rebuilt. Only when the object's template or one of its locomotors changed.
   - `body`: re-resolves the active armour when the template changed (an in-place armour needs nothing). `maxHealth` and `initialHealth` are copied when the object is created and are `newObjects`.
   - `experience`: takes the template's new table (read when a kill is scored and whenever points are added).
6. **Hash rule (M7-D4).** The world keeps the live diff of step 2; `World.hash()` writes `u32 fnv(canonical liveDiff)` **only while it is non-empty**. No existing golden hash moves; apply plus revert, in one tick or later with the same state,
   gives the base hashes; an apply that leaves the effective content equal to the start content writes no bytes. (State that an apply changed and a revert does not restore, as an ammo count clamped to a smaller clip, is object state, not content.)
7. The event `overlayApplied`.

A live apply of a stack that changes nothing the world uses (`cost.money` set to the value it has) is accepted, counts as an apply, and leaves the diff empty.

## Live-field registry (`liveFields.ts`)

A whitelist of `(kind, pattern, policy)` rows, written in patterns (`patternOf`): `live` = existing objects use the new value from their next read; `newObjects` = only objects created afterwards; anything not listed is `restart`.
`classifyLiveField(kind, pattern, componentType?)`, `classifyLivePath(kind, path, componentType?)` and `classifyClone(kind)` are exported from `@threat-command/sim`; the panel's catalogue test uses them. 38 rows:

| Kind | Patterns | Policy | Pickup |
|---|---|---|---|
| weapons | `damage.primary`, `damage.secondary`, `damage.primaryRadius`, `damage.secondaryRadius`, `range`, `minRange`, `delayBetweenShotsMs.min`, `.max`, `clipSize`, `clipReloadMs`, `autoReloadWhenIdleMs`, `preAttackDelayMs`, `projectileSpeed`, `scatter.radius`, `scatter.vsInfantry`, `bonuses[].percent` | live | in place; a projectile in flight keeps its speed; a shot already fired detonates with the definition it reads at detonation |
| armors | `damagePercent.*` | live | in place |
| locomotors | `speed`, `speedDamaged`, `minSpeed`, `acceleration`, `accelerationDamaged`, `braking`, `turnRateDegPerSec`, `turnRateDamagedDegPerSec`, `lift`, `liftDamaged` | live | `onContentChanged` rebind (a Locomotor is a per-object copy) |
| objects | `cost.money`, `cost.buildTimeSec` | live | next queue or charge; an item in production recomputes its time every frame |
| objects | `vision.range`, `vision.shroudClearRange` | live | verified: `updateLooks` re-compares every object's wanted look on every update, and the guard states read `visionRange` on each scan (plan 17 question 2: **live**, not new objects only) |
| objects | `experience.value`, `experience.required` | live | verified: `Experience.onContentChanged` takes the new table (the read site is the object's own config, which a template swap alone would not reach) |
| objects | `components[].config.maxHealth`, `.initialHealth` (body types) | newObjects | the body copies them when the object is created (EA does the same) |
| objects | `weaponSets[].weapons[].ref`, `armorSets[].armor`, `locomotorSets[].refs` | live | ref swap in `onContentChanged` |
| weapons, armors, locomotors | `clone` | live | new map entries |
| objects | `clone`, and every other field | restart | refused live; the panel offers "Restart with this stack" |

An object that has no `experience` component (not trainable, all values 0) does not gain one from `experience.value`; for it the row is `newObjects` in effect. No other row has such a case.

Every row has a named test in `tests/content/live.test.ts` (`live › the registry: one pickup test per row`) proving the stated pickup on an **existing** object (or its absence, for `newObjects`); a test asserts that the drivers are exactly the registry's rows.

## Why in place

About 35 sim files read content today (combat data, production, availability, AI ...), and some capture it at assembly. A content-handle refactor touches all of them and still needs the per-object rebinds; a replay from tick 0 has the wrong meaning
(the change would have been true all game) and takes tens of seconds. The risk is a forgotten derived cache; the registry and one test per row contain it.

## For the worker's preview (`tuning.preview`)

`planStack(stockDocs, stack, start?)` returns `{ ok, plan: { rules, touched, trace, warnings, leaves, classification } }` or `{ ok: false, errors }` without touching any world; `startStateOf(stockDocs, startStack)` builds `start`
(the diff is measured from it); `rulesetInputToDocs(ruleset)` builds the stock docs. `formatTrace(trace, entry?)` is the text the CLI prints and the panel's rows mirror. The classification is the same one `overlay.apply` refuses on, so a
preview that says `restart` is a stack the world would refuse.

## Tests

`tests/content/live.test.ts` (behaviour, refusals, worlds do not share, the hash rule, the start stack, the incremental compile against a full one, one test per registry row, the vision and experience read sites),
`tests/content/liveFields.test.ts` (the table), `tests/core/overlayCommand.test.ts` (the refusals the world owns, `contentState`, the log round trip), `tests/scenario/m7Revert.test.ts` (every overlay scenario run without its overlay
gives the base twin's golden hashes and content hash; apply then revert keeps the base hashes), `tests/scenario/m7Live.test.ts` (the runner forms, replay from the log, the Tomahawk's first-shot difference).
