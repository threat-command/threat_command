# Scenario format `gen.scenario/3`

The conformance suite as data (plan 10). A scenario is a starting state, a command log, expectations with tolerances and optional golden
hashes. The same file runs headless (`npm run scenario`) and in the browser (`?scenario=`); the sim cannot tell the difference.
A recorded game (the client's command log plus seed and setup) is a scenario without `expect`. Types and validator:
`packages/packs/src/simScenario.ts` (`validateScenario`); runner: `packages/sim/src/scenario/run.ts`.

**Versions.** `gen.scenario/1` (Milestone 5, decision M5-D8) only adds: optional fields, command types, check kinds and the
`skirmish` block. `gen.scenario/2` (Milestone 6, decision M6-D3, phase 0) only adds again: AI players, the roster, replay mode, command sources,
`#id` refs, ten command types and six check kinds (sections "Version 2" below). Every `gen.scenario/0` and `/1` file is valid unchanged and keeps its
schema string; the validator rejects a document that uses an addition of a later version and names the field. There is no converter because there is
nothing to convert: to use an addition, change the `schema` string. `gen.scenario/3` (Milestone 7, decision M7-D2, phase 0) adds the tuning overlays: the top-level `overlays`
and the `overlay.apply` command (section "Version 3" below). Every `/0`, `/1` and `/2` file is valid unchanged. New files are written as `/3`. The type is `ScenarioV2`
(also named `ScenarioV3`; `ScenarioV1` and `ScenarioV0` are deprecated aliases of it, so the older imports compile).

## Fields

| Field | Meaning |
|---|---|
| `schema` | `"gen.scenario/2"` (or `"gen.scenario/1"` or `"gen.scenario/0"`, see above) |
| `id` | unique name, `zh.crusaders-vs-overlords` |
| `description` | what it sets up and **the independent basis of every expectation** (arithmetic from the data, never a sim run). Estimated bounds are marked ESTIMATED |
| `ruleset` | `{pack, schema}`: `pack` is `zh-rules` (real data, local only) or `fixture:<name>` (a synthetic ruleset in `tests/fixtures`, runs in CI: `mini`, `base`); `schema` a semver range of the ruleset schema, `^1` or `^2` |
| `seed` | integer; the logic RNG seed |
| `map` | `{synthetic: <sim-map recipe>}` (`flat`, and WP-B's `ridge`, `cliffWall` ...) `{simMap: <gen.sim-map/0>}`, or `{stockMap: "zh.<slug>"}`, a map of the `zh-maps` pack by id (`zh.final-crusade`). The runner does not read packs: the CLI loads the map from `--packs <dir>/zh-maps` and the game from the open game data, both through `fromMapPack`, so the same file has the same hash in both. A run without the map available is skipped (an error under `GEN_REAL_REQUIRED=1`) |
| `players` | `{id, faction, enemies?, allies?, color?}` and, in v1, `money?` (integer, default 0; with a `skirmish` block, the game data's `defaultStartingCash`), `type?` (`human` default, or `computer`), `sciences?`, `rank?` (1..5, default 1; sets the skill points to the rank's threshold), `upgrades?` (completed player upgrades at tick 0). Ids are unique; relations are symmetric; unlisted pairs are neutral; player indexes are 1.. in order (0 is neutral) |
| `objects` | `{ref, template, owner, pos: [x, y] or [x, y, z], yawDeg?}`; `ref` names the object in commands and checks; z defaults to the terrain height. v1 adds `complete?` (default true: the object is finished and `World.buildComplete` runs; false places it under construction at `constructionPercent`, default 0, with no builder, for a dozer to resume), `upgrades?` (object upgrades given after it exists), `boxes?` (a supply truck's load or a warehouse's stock; an error on any other object) |
| `skirmish` | v1. `{map, spawnMapObjects, players: [{id, faction, start}]}`: runs the skirmish setup of plan 3.9 and 6.13 on a real map (`map` must equal `map.stockMap`). `spawnMapObjects` first creates the map's structures, supply sources and units; then each player's start building and starting units are placed at `player<start>Start`. Created objects are named `<player id>.start` and `<player id>.unit1` ... `<player id>.unitN` in creation order. A skirmish scenario may omit `objects` |
| `commands` | `{tick, player, type, objects: [ref], ...}`; ticks are integers >= 1 in non-decreasing order; a command with `tick: N` runs during step N. A ref must exist when the command runs: objects of `objects` and `skirmish`, or units named by `train.as`. Types below |
| `run` | `{maxTicks, until?}`; `until` is `{anyPlayerHasNoUnits}` (a player that started with units has none left; units are objects of kind vehicle, infantry, aircraft, hero or boat; units produced during the run do not count as starting units) or `{allArrived}` (after the last command, every ordered mover's AI is idle) |
| `expect` | list of checks (below); the scenario passes when all hold |
| `hashes` | `{every, values, controllers?}`; `values[i]` is the state hash (8 hex digits) after tick `(i + 1) * every`; v2 `controllers[i]` is the controller hash at the same ticks (written when the run had controllers); written by `--record`, verified on every run |
| `roster` | v2. A committed roster file path (`content/rosters/zh-core-m6.json`, read by the CLI relative to the working directory) or `{objects, upgrades}` inline: the match builds and researches only those ids (decision M6-D4) |

## Commands

| `type` | Fields | Sim command |
|---|---|---|
| `move`, `attackMove`, `attackPosition` | `objects`, `to: [x, y]` | same name |
| `guardPosition` | `objects`, `at: [x, y]` | same name |
| `attackObject`, `guardObject` | `objects`, `target` | same name |
| `stop`, `debug.kill` | `objects` | same name |
| `debug.setVeterancy` | `objects`, `level` | same name |
| `build` (v1) | `objects: [dozer]`, `template`, `pos: [x, y]`, `yawDeg?` | a dozer places a structure |
| `resumeBuild`, `repair`, `dock`, `enter` (v1) | `objects`, `target` | same name |
| `train` (v1) | `objects: [producer]`, `template`, `count?` (queues N entries), `as?` | queues unit production. `as` names the units produced from now on by that producer and template: the first is `<as>`, then `<as>2`, `<as>3` ... (until a later `train` with `as` for the same producer and template) |
| `upgrade` (v1) | `objects`, `upgrade` | the building researches an upgrade |
| `cancel` (v1) | `objects: [producer]`, `entry` | cancels a production entry by id (entries are numbered from 1 per producer) |
| `cancelBuild`, `sell`, `evacuate`, `toggleOvercharge` (v1) | `objects` | same name |
| `setRally` (v1) | `objects`, `to: [x, y]` or `null` | sets or clears the rally point |
| `exit` (v1) | `objects: [container]`, `passenger` | a passenger leaves a container |
| `debug.giveMoney`, `debug.addSkillPoints` (v1) | `amount`, `toPlayer?` (default the commanding player); no `objects` | deposits money (negative withdraws, floored at 0) / adds skill points |
| `debug.damage` (2050, v5+) | `objects`, `amount` (> 0), `damageType?` (a named type is a real hit from the commanding player, armour applies; absent is unresistable) | damages the objects; `subdualUnresistable` subdues one that has a subdual cap |
| `debug.complete` (v1) | `objects` | finishes construction now |
| `debug.setUpgrade` (v1) | `objects`, `upgrade`, `on?` (default true) | gives or removes an object upgrade, or a player upgrade when the ruleset declares the upgrade `player` |

## Checks

| `check` | Fields | Holds when |
|---|---|---|
| `winner` | `is` | exactly one player (of two or more that started with units) still has units, and it is `is` |
| `count` | `owner`, `alive?` (default true), `min`, `max` | live units (or, with `alive: false`, dead units) of the player at the end are in range |
| `alive` | `ref`, `is?` (default true) | the object is alive (not dying, not destroyed) at the end |
| `health` | `ref`, `min`, `max` | body hit points at the end (0 when dead) |
| `position` | `ref`, `near`, `within`, `byTick?` | at the end of the run, or, with `byTick`, at **some** tick up to it, the object is within `within` of `near` |
| `endTick` | `min`, `max` | the run ended in that tick range |
| `event` | `type`, then `count`, or `min` and/or `max`; v1: `where?`; `minTick?`, `maxTick?` | the number of events of that type over the run, or, with `minTick` and/or `maxTick`, over the ticks in that range (inclusive). `where` is `{field: value}`: every field of the event must equal its value; a string that names a scenario ref matches that object's id (`{"producer": "wf"}`) |
| `pathVia` | `ref`, `cells` | the trajectory enters every listed 10-unit cell `[cx, cy]` |
| `minSeparation` | `owner`, `distance`, `fromTick` | from that tick, no two live objects of the owner come closer (centres) |
| `noIdleStuck` | `within?` (default 50) | at the end no ordered mover sits idle farther than that from its last goal |
| `maxExcursion` | `ref`, `from`, `atMost`, `fromTick?` (v5) | the object is never farther than `atMost` from `from` (with `fromTick`, from that tick on: a unit that walks in first) |
| `facing` (v5) | `ref`, `at`, `withinDegrees`, `minTicks` | on every tick `ref` is working (`activelyConstructing`: building, resuming, repairing) its heading is within `withinDegrees` of the bearing to `at`, and it worked at least `minTicks` ticks |
| `spread` (v5) | `refs` (two or more), `min`, `atTick?` | the mean distance between every pair of `refs` at `atTick` (default the end) is at least `min` (a squad spread over an area, not stacked) |
| `travel` (v5) | `ref`, `atLeast`, `fromTick?`, `toTick?` | the path length `ref` walked over the span (the whole run by default) is at least `atLeast` (a patrol moves; a unit that stands still fails) |
| `altitude` | `ref`, `min`, `max`, `fromTick`, `toTick?` | height above the ground under it stays in range at every tick of the span |
| `money` (v1) | `player`, then `is`, or `min` and/or `max`; `atTick?` | the player's money after that tick (default the end of the run) |
| `player` (v1) | `player`, `field`, then `is` (number or boolean), or `min` and/or `max`; `atTick?` | `field` is `energyProduction`, `energyConsumption`, `brownOut`, `radar` (the player has radar now), `rank` (1-based level), `skillPoints` or `brownoutTier` (0 to 3; `docs/components/power-upkeep.md`) |
| `templateCount` (v1) | `owner`, `template`, `complete?`, `min`, `max`, `atTick?` | live objects of the owner with that template id; `complete: true` counts finished objects, `false` those under construction, absent both |
| `interval` (v1) | `from: {event, where?}`, `to: {event, where?}`, `min`, `max` | ticks from the first matching `from` event to the first matching `to` event at or after it |
| `object` (v1) | `ref`, `field`, then `is`, or `min` and/or `max`; `atTick?` | `field` is `constructionPercent` (-1 when finished), `boxes` (a truck's load or a warehouse's stock), `contained` (inside a container), `disabled` (any disabled flag), `health`, `shield` (2050: the Aegis pool now, 0 for an object with no shield), `heat` (2050: the heat points now, 0 for an object with no heat). An object that does not exist at that tick fails the check ("unavailable") |

The set is closed but extendable (add a kind to `simScenario.ts`, `expect.ts` and this table in one commit). Every check reports the measured value.
Booleans read as 1 and 0, so `is: true` and `is: 1` are the same. A check with `atTick` reads the value recorded after that tick; the runner
records exactly the series the scenario's checks name, so unused checks cost nothing.

## Version 2 (Milestone 6)

**Players and setup.** `players[].ai: {difficulty: "easy"|"normal"|"hard"}` makes a computer player with a controller (implies `type: "computer"`; an
explicit `human` is an error); `skirmish.players[].ai` does the same inside a skirmish block. The runner asks the engine parts' controller factory
(`EngineParts.controllers`) for each AI player in player order and registers the result with `World.addController`; a player whose factory answers `null`
has no controller; no factory at all is an error naming the player. `run.controllers: "off"` (or `RunOptions.controllers`) builds none: the scenario must then
carry the controller commands itself (below).

**Command sources and replay.** Any command may carry `source: "ai"` (default `"player"`). A controller's commands are logged with source `ai`
(`World.commandLog()`), and `logToScenarioCommands(log, playerId)` turns a log into scenario commands: objects as `#<id>` refs (an object id; v2 only),
`build` yaw as exact `yawRad`, controller commands with `source: "ai"`. Replaying that list with `run.controllers: "off"` in a scenario with the same setup and seed gives
the same world hashes as the live game (command-replay equivalence, plan 5.1); `m6-p0-controller-replay.json` is the checked-in twin of
`m6-p0-controller.json`. The controller hash is separate and covers only the live run.

**Commands added in v2.**

| `type` | Fields | Sim command |
|---|---|---|
| `hunt` | `objects` | same name (WP-A) |
| `guardArea`, `attackArea` | `objects`, `area` (a map area name) | same name (WP-A) |
| `followPath` | `objects`, `path` (a waypoint label), `asGroup?` | same name (WP-A) |
| `fireWeapon` | `objects`, `slot`, `target?` or `pos?` | same name (WP-B) |
| `switchWeapon` | `objects`, `slot` | same name (WP-B) |
| `setAttackPriority` | `objects`, `set` (string or `null`) | same name (WP-A) |
| `ai.giveMoney` | `amount`; no `objects`; the commanding player receives it | EA's skirmish money cheat; needs `source: "ai"`, else the sim refuses it `aiOnly` |
| `ai.teleport` | `objects: [ref]`, `to: [x, y]` | EA's stuck-dozer teleport; needs `source: "ai"` |
| `debug.reveal` | `toPlayer`; no `objects` | reveals the whole map to the player for good |

Until a work package registers its handler, its commands are refused `noHandler` (never dropped).

**Checks added in v2.** Player fields name scenario player ids.

| `check` | Fields | Holds when |
|---|---|---|
| `victory` | `winners?`, `defeated?`, `minTick?`, `maxTick?` (at least one of `winners`, `defeated`) | `winners`: a `gameOver` event happened with exactly these winners (order-insensitive); `defeated`: exactly these players got a `playerDefeated` event. `minTick`/`maxTick` bound the `gameOver` tick (with `winners`) or the latest listed defeat (with `defeated` alone) |
| `aiEvent` | `player`, `type`, `where?`, `nth?` (default 1), `minTick?`, `maxTick?` | the `nth` event of that `ai*` type for the player, among those matching `where`, exists and its tick is in the window |
| `aiState` | `player`, `counter` or `flag`, then `is`, or `min` and/or `max` (a flag takes only `is`: true or false); `atTick` | the AI counter (number) or flag after that tick, read from the `aiCounter` and `aiFlag` events; absent reads as 0 or false |
| `sight` | `viewer`, `ref`, `is` (`visible`, `fogged`, `hidden`), `atTick` | `VisionService.sightOf(viewer, ref)` after that tick (an object that is gone is unavailable, a failure) |
| `cell` | `viewer`, `pos: [x, y]`, `is` (`clear`, `fogged`, `shrouded`), `atTick` | `VisionService.cell` of the partition cell holding the position, after that tick |
| `order` | `events: [{event, where?}, ...]` (at least two) | the events occur in that order: each is the first matching event after the previous one in the event stream |

Every one has a passing and a failing case in `packages/sim/tests/scenario/runnerV2.test.ts`; the validation rules are in `packages/packs/tests/scenarioV2.test.ts`.

## Version 3 (Milestone 7)

Overlays are tuning patches on the ruleset (`docs/formats/overlay.md`). Two additions, both rejected with the field named in a document that declares an older schema:

- **`overlays`** (top level, optional): an ordered list of `string | OverlayV1`. A string is the path of an overlay file, read by the caller (the CLI reads it relative to the working
  directory, as roster paths are; the sim reads no files); an object is an inline overlay document. The runner applies the stack to the ruleset files BEFORE compile
  (`applyOverlays`, then `compileContent`), so the content hash covers it and the sim never sees an overlay. `npm run scenario -- <files> --overlay <file>` appends to this list.
  The validator checks only that an inline entry is an object with `"schema": "gen.overlay/1"`; `validateOverlay` and `applyOverlays` do the rest when the runner loads the stack
  (an invalid stack is a run error, not a validation error of the scenario). An empty list is the base run.
- **`overlay.apply`** (command): `{ tick, player, type: "overlay.apply", stack: (string | OverlayV1)[] }`. `stack` is the whole desired stack at that tick, not a delta; `[]` is Vanilla.
  It names no `objects`. Entries resolve like `overlays`. Any command may carry `source`; `"ai"` is accepted by the validator so a scenario can pin the refusal (`overlayNotAllowed`).
  A scenario with `overlays` or an `overlay.apply` command runs on content compiled for that run alone (the world owns it: `SimConfig.live`), because live updates change compiled
  definitions in place. The sim refuses the command with `overlaysDisabled`, `overlayNotAllowed`, `overlayInvalid` or `overlayNotLive` (see `docs/components/live-content.md`).

A run with live applies reports them in the result: `liveContent: [{ tick, stackHash, liveDiffHash }]`. The state hash gains bytes only while the live diff from the start content is non-empty
(decision M7-D4), so a scenario that applies and reverts in one tick records the same hashes as the base run, and no existing scenario's hashes move.

Validation rules: `packages/packs/tests/scenarioV3.test.ts`. Runner behaviour is Milestone 7 WP-A's; until it lands the runner refuses a scenario that has `overlays` or an `overlay.apply` command (it never runs on the base content silently).

## Running

`npm run scenario -- <file|dir>... [--packs <dir>] [--record] [--trace <ref>] [--json] [--profile]`

- Directories are searched recursively for `*.json`, in name order. `--packs` (default `$GEN_PACKS`, then `packs`) is the folder holding `zh-rules/`.
- Prints per scenario `PASS`/`FAIL`, the end tick, winner, content hash and final state hash, each check with its measured value, and the hash comparison.
- **Exit codes:** 0 every expectation held (skipped scenarios count as held); 1 an expectation or recorded hash failed; 2 usage, unreadable or invalid file.
- A `zh-rules` scenario is **skipped** with a message when the pack is missing, or when the scenario needs a newer ruleset schema than the pack carries (`ruleset.schema` `^2` against a `gen.rules/1` pack); `GEN_REAL_REQUIRED=1` turns the skip into a failure. A `fixture:` scenario always runs (`fixture:mini`, `fixture:base`).
- `--record` rewrites the file's `hashes` (every 30 ticks unless the file says otherwise). Golden data: re-recording needs a commit message saying which behaviour changed.
- `--trace <ref>` prints the object's position, yaw, AI state and hit points every tick. `--json` prints the results as JSON. `--profile` prints mean, p95 and max tick time. `--replay` runs each scenario a second time from its own command log (the AI's commands included) with the controllers off and fails unless every recorded hash and the final hash are the live ones.

## Rules for writing expectations

1. The basis is in `description`, derived from the data (hit counts, speeds, ranges, costs, build times). Never run the sim to find the number.
2. Prefer outcomes (winner, who is alive, arrival by a tick) over exact ticks; use hashes only as golden data. Where movement decides the timing, mark the
   bound ESTIMATED and give its arithmetic.
3. A check that cannot fail is a bug: each kind has a failing case in `packages/sim/tests/scenario/runner.test.ts` (the M4 kinds) and
   `runnerV1.test.ts` (the M5 kinds), and each validation rule has one in `validate.test.ts` and `validateV1.test.ts`.
4. A scenario for a mechanism must be shown to fail when the mechanism is broken (the mutation table of the milestone plan, 11.1).

5. (v2) A scenario with controllers is deterministic like any other: the same scenario twice gives the same world and controller hashes; with
   `run.controllers: "off"` and the controller commands in `commands` it gives the same world hashes (`m6-p0-controller` and its replay twin).
