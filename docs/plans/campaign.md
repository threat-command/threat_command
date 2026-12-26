# Campaign: build plan for the framework and mission 1.1

Dec 20, 2026 · build plan · design: `docs/plans/campaign-2050.md` (its section 10 recommendations are the decisions) · originality: `docs/plans/2050-originality.md` §2

**Recommendation: ready to implement.** The first landing is the mission director in the sim, the `gen.mission/0` format with its validator, the smallest set of screens that plays a mission (a Campaign entry, a briefing, an objectives panel with comms lines, a result card), and mission 1.1 "Landfall". There are six work units. The contract lands first. After it, three units run in parallel on separate files, then the screens, then the integration tests. Nine places where the design meets the code needed a choice, and section 1 records each one. None of them reopens a section 10 decision.

**Out of this landing (later phases, section 9):** the per-player tech allow-list (E4), AI hooks for scripted teams (E5), map-kit support for mission layers (E2), camera and letterbox (E7), feats (E9), the mission board and campaign map, and every condition and action that 1.1 does not use.

## 1. Where the design meets the code

| # | The design says | The code says | This plan |
|---|---|---|---|
| 1 | The director is a sim controller in "the same slot the AI uses" (6.1) | `World.addController` allows one controller per player and refuses player 0. `ControllerCtx.issue` throws when `command.player` is not the controller's own player (`core/world.ts` `runControllers`; `docs/components/controllers.md` R1, R3). A director must act for every player. | The director gets its **own kernel slot**, `ws.director`, which runs first in step 0. It keeps the controller rules: a read-only view, its own rng stream, a `writeHash`, and the replay contract. It is not a `Controller`. |
| 2 | `mission.*` commands are issued only by the director | `CommandSource` is `'player' \| 'ai'`, and `AiCommandSource = CommandSource` (`contracts.ts:345`) feeds unit AI rules (`ai/machine.ts`, `mob`, `hazard`, `stealth`, `dock`). Three validators accept only those two values (`client/save/format.ts:100`, `packs/simScenario.ts:723`, `game/replay/record.ts:37`). The load and replay feeds skip `'ai'` (`simHost.ts:500, 533`). | Director commands use **source `'ai'`**, so the load, replay, save format and drain order stay as they are. The gate is in `applyCommand`: a `mission.*` command from any source other than `'ai'` is refused with the new reason `missionOnly`. `ControllerCtx.issue` throws on `mission.*`, so the director is the only producer. Rejected: a new `'mission'` source. It gives a cleaner log, but it widens the unit-AI source type and touches five call sites for no gain in safety. |
| 3 | `win` and `lose` are actions | The victory service ends the game by itself once one alliance is left (`victory/index.ts` `step`). The director runs one tick later, so its objective marks would arrive after `gameOver`. | When the world has a mission, the victory service still applies defeats but **never declares the end by itself**. `VictoryService.declare(winners)` ends it with `VictoryCause` `'mission'`, emitted in step 6b of the same tick. |
| 4 | Scripted teams run beside the AI player (E5, 5 days) | The skirmish AI recruits from its default team (`aiplayer/teams/index.ts` `tryToRecruit`), so units spawned for an AI player would be taken over. | A mission may declare **script players**: no start, no controller, allied by team. Only the director orders their units, and the AI never sees them as its own. E5 is not needed for 1.1. |
| 5 | The start descriptor names the mission `{ id, version }` (4.3) | A 2050 save already carries what it needs to rebuild its world (`start.mapSource`), and replays carry `SkirmishSetup` whole. | `SkirmishSetup.mission` carries `{ id, version, hash, difficulty, compiled }`, the compiled mission inline (a few KB). Saves and replays then rebuild exactly with no mission registry, and an old version still loads. |
| 6 | Words in `content/campaign/words/<id>.md`, cards form | `HelpBook` globs only `content/help/u2050/**/*.md` (`help/helpBook.ts:10`). | Add a campaign words loader with its own glob that reuses the `kind: cards` parser. The words are not added to the Field Manual. |
| 7 | Mid-mission saves are ordinary saves | `Shell2050.launch` gives a load no run ("a load, a replay and a re-played opening never get one"), and the guided game drops its coach on load. | A mission's run comes from the save's `start.mission`, not from `nextRun`, so a load mounts the panel again. The panel reads mission state from the sim, so it is correct from the first frame after the load. |
| 8 | Base and assault needs a tech allow-list | Only the global `SimContent.roster` exists; the per-player allow-list is E4 | 1.1 does not need it. It uses the existing `noSuperweapons` and `noRushTicks`. E4 comes with the missions that need it (1.3 and 2.1). |
| 9 | Named areas in a mission layer on the map (E2) | `map.json` has `ai.areas`, but changing First Light changes its `logicHash` and the guided game's saves | 1.1's areas are circles in the mission file. The map stays unchanged, and the validator checks each area against the compiled map. |

## 2. The format: `gen.mission/0`

**Where things live.**
- Missions: `content/campaign/act<n>/<id>.json`, so 1.1 is `content/campaign/act1/landfall.json`.
- Words: `content/campaign/words/<id>.md`, plus `content/campaign/words/people.md` for the speakers.
- Types and compiler: `packages/packs/src/mission.ts`. Validator: `packages/packs/src/missionValidate.ts`. Both are pure and run in the browser.
- Spec: `docs/formats/mission.md`.

**Types** (the contract WU0 pins):

```ts
type Slot = number;                                   // 1-based player index in the match
type Scaled = number | { easy: number; normal: number; hard: number };
type MissionDifficulty = 'easy' | 'normal' | 'hard';

interface MissionDoc {
  schema: 'gen.mission/0';
  id: string;                  // stable key: progress, URL, saves ("landfall")
  version: number;             // bump when the content changes
  number: string;              // shown, "1.1"
  act: number;
  words: string;               // words file id
  map: { core: string };       // core map slug
  difficulty: { default: MissionDifficulty };
  setup: { cash: number; noRushMinutes?: number; superweapons?: 'none' };
  players: MissionPlayer[];
  areas: { id: string; circle: [x: number, y: number, r: number] }[];
  units: MissionGroup[];       // placed at the start (setup, not commands)
  teams: MissionTeam[];        // spawned by triggers
  objectives: { id: string; kind: 'primary' | 'optional'; start: 'hidden' | 'active' }[];
  triggers: { id: string; when: Condition[]; do: Action[] }[];   // fires once; conditions ANDed
  feats?: [];                  // reserved for E9
}
type MissionPlayer =
  | { slot: 1; kind: 'human'; faction: string; general: string; start: number; team: number }
  | { slot: Slot; kind: 'ai'; faction: string; general: string; start: number; team: number; level: Record<MissionDifficulty, 'easy' | 'normal' | 'hard'> }
  | { slot: Slot; kind: 'script'; faction: string; team: number; colorOf: Slot };
interface MissionGroup { team: string; owner: Slot; at: string /* area */; units: { template: string; count: Scaled }[] }
interface MissionTeam { id: string; owner: Slot; units: { template: string; count: Scaled }[] }

type Condition =
  | { type: 'time'; atLeast: number }                                   // game seconds
  | { type: 'owns'; player: Slot; template: string; count: number }    // live, finished
  | { type: 'teamDestroyed'; team: string }                            // had members, none alive
  | { type: 'playerDefeated'; player: Slot }
  | { type: 'objective'; id: string; is: ObjectiveState }
  | { type: 'flag'; name: string }
  | { type: 'any'; of: Condition[] };
type Action =
  | { type: 'spawnTeam'; team: string; at: string }
  | { type: 'orderTeam'; team: string; order: 'attackMove' | 'move' | 'guard'; to: string }
  | { type: 'objective'; id: string; state: 'active' | 'complete' | 'failed' }
  | { type: 'say'; line: string }                                       // words key; client event only
  | { type: 'setFlag'; name: string }
  | { type: 'end'; result: 'win' | 'lose' };
type ObjectiveState = 'hidden' | 'active' | 'complete' | 'failed';
```

`compileMission(doc, difficulty) → CompiledMission` resolves each `Scaled` to a number and each area to a point and radius. It also fixes the player list: slot players first, then script players in file order. Its `hash` is FNV-1a over the canonical JSON. The sim only ever sees `CompiledMission`; the difficulty table stays in the client.

**`validateMission(doc, ctx?)`** returns every fault with its path, in the style of `validateMapSrc`. `ctx` optionally supplies the templates, the compiled map (bounds, start count, passability) and the words keys. The validator checks:
- **Shape.** The schema matches, and every id is unique within its kind.
- **References.** Every reference resolves: areas, teams, objectives, flags (each must be set by some action), templates and words keys.
- **Players.** There is exactly one human, at slot 1. AI slots have a start within the map's starts. Script players have no start, and their `colorOf` is a slot player.
- **Areas.** Each area lies inside the playable area, and its centre is passable.
- **Counts and types.** Counts are whole numbers of 0 or more. Every condition and action type is known.
- **Endings.** At least one `end: win` and one `end: lose` exist.

`npm run mission -- validate <file>` runs it, and `npm run content -- check` validates every committed mission, so the frozen gate covers them.

## 3. The mission director (sim)

**Code.** New folder `packages/sim/src/mission/`:
- `director.ts`: the director and its state record.
- `conditions.ts` and `actions.ts`.
- `state.ts`: the mission's world state.
- `handlers.ts`: the `mission.*` command handlers.
- `place.ts`: start placement.
- `index.ts`: exports.

**Kernel hooks** in `core/world.ts`:
- `SimConfig.mission?: CompiledMission`.
- `World.setDirector(d)`, and a read-only `World.mission(): MissionView | null`, also on `ReadonlyWorldView`.

**Where it runs.** The director runs in step 0, before the controllers. EA runs its script engine before the AI, and decision M6-D1 copied that order.
- It reads the world only through the read-only view, behind `guardView` when `guardControllers` is set.
- Its commands go through `queue.pushNow(…, 'ai')`, so step 1 applies them first, in the order they were issued.
- Each trigger is checked at most once a tick, in file order, and fires once.
- World state, objective states included, is read as it was at the start of the tick. Flags set by an earlier trigger are seen in the same tick.
- An `orderTeam` that follows a `spawnTeam` in the same trigger is held in the director's state and issued on the next tick, to the ids the spawn recorded.

**Randomness.** The director has its own stream, `createRng(config.seed ^ DIRECTOR_SALT)`, chosen so it cannot equal any `controllerSeed(player)`. 1.1 draws nothing from it. It exists so later random choices never touch the logic stream (controllers R6).

**State and hashes.**

| State | Lives in | Written by | Hash | Checkpoint |
|---|---|---|---|---|
| Fired triggers, flags, held orders, rng | `ws.director` (the kernel record; `persistClasses` for the director class) | the director in step 0 | folded into `controllersHash()` behind a tag, **only when a director exists** | walked as part of the kernel record |
| Objective states, team member ids, the end | `ws.mission` (kernel record) | `mission.*` handlers and `placeMission` only | folded into `hash()` behind a tag with the mission's `hash`, **only when `SimConfig.mission` is set** | walked as part of the kernel record |

This split keeps controllers rule R5. A mission game replayed from its log with the director switched off reaches the same `hash()` every tick, because objective states and spawns are commands. A world without a mission writes no new byte to either hash, so no recorded scenario, test save or replay moves.

**Commands.** All three carry `player: 0` (the neutral player stands for the mission), and their handlers resolve owners from `SimConfig.mission`:
- `mission.spawnTeam { team, at }` creates the team's units at the area centre, in a fixed ring layout with no rng. It records their ids in `ws.mission.teams`.
- `mission.objective { id, state }` changes an objective's state and emits `missionObjective`. It does nothing once the mission has ended.
- `mission.end { result }` calls `victory.declare`. Win means slot 1 and its allies among the slot players; lose means the slot players hostile to slot 1.

`orderTeam` is not a mission command. The director issues an ordinary `attackMove`, `move` or `guardPosition` for the team's owner, with the recorded ids. That order passes the normal ownership and visibility checks, and unit AI treats it as an `'ai'` order (rule B).

**How a forged command is refused.** There are three layers:
1. `applyCommand` refuses a `mission.*` command whose source is not `'ai'`, with `missionOnly`.
2. Every page command enters as `'player'` (`SimHost.command`), and the page cannot choose the source.
3. A loaded save's logged `'ai'` entries are skipped, not fed, so an edited save cannot inject a mission command.

**Start placement.** `placeMission(world)` runs after `startSkirmish`, in setup, the same way `spawnMapObjects` does. It creates each `units` group by the spawn routine and records team ids. A load rebuilds the world through the same path before it restores.

**Script players.** The host appends them after the slot players as `type: 'computer'` with no difficulty and no controller. They are allies of their team and enemies of everyone else. They never own a counting structure, so the victory service never counts them.

**Events.** `missionSay { line }` comes from the director (through its emit, limited to `mission*` types). `missionObjective { id, state }` comes from the handler. Neither is hashed.

**Conditions and actions in this landing:** exactly the list in section 2. Every condition reads data that already exists: `objectsOf(owner)`, `victory.isDefeated`, the tick, and the mission state. On a map the size of First Light, no index is needed. The tick bench on mission 4.5 belongs to a later phase.

## 4. Host and client

**Host** (`apps/game/src/sim/`):
- `protocol.ts`: `SkirmishSetup.mission?: MissionStart` and `UiState.mission?: MissionView` (objectives with their states, ended).
- `rulesSkirmish.ts`: `rulesSkirmishOf` passes the mission through. That covers both the page and `scripts/testSaves/lib.ts`.
- `simHost.ts` `buildWorld` does the following when there is a mission:
  - sets `SimConfig.mission`;
  - appends the script players with their relations;
  - calls `placeMission` after `startSkirmish`;
  - calls `world.setDirector(createMissionDirector(world))`;
  - adds a `missionFact` to `ui`, shaped like `dominationFact`, so a game without a mission sends the same `ui` as before.
- The end-screen numbers and `gameOver.stats` cover slot players only.

**Launch.** Main menu → **Campaign** (after First game) opens the campaign screen. For this landing it lists 1.1 with its done mark and the best difficulty played. The mission board belongs to a later phase.
- Choosing 1.1 opens the **briefing**: act and number, title, a still-portrait placeholder (the speaker's initials on a faction-coloured plate), the brief text, the objectives shown at the start, a difficulty choice (Easy by default, the last one played remembered), Start and Back.
- Start calls `Shell2050.startMission(id, difficulty)`, which works like `startChallenge`. It sets `nextRun = { kind: 'mission', … }` (a new `RunKind` arm), builds the `Setup2050` and slots from the mission, and passes the `MissionStart` to `beginRulesSkirmishOn`.
- `?game=2050&mission=landfall[&difficulty=normal]` opens the briefing directly, for QA and links. It is a direct start, so it never shows the first-run offer.

**Saves.** `pendingStart` (`2050.skirmish`) gains `mission: MissionStart`. This is a launcher-owned field under `start.*`, so `docs/formats/save.md` gets one row and the schema does not change. A load passes `start.mission` back into `launch`, and the panel mounts again (section 1, item 7). Replays carry it inside `ReplaySetup.skirmish`. A mission replay plays, but without the panel for now.

**In the game** (`apps/game/src/ui/theme2050/campaign/`). These pieces reuse the coach and the challenge panel:
- **Objectives panel.** It takes the coach's place at top left, and tips are held back as in the guided game. It has a card and a pill, built the way `ChallengePanel` builds them. It lists active objectives, primary ones first and optional ones marked as optional, and shows complete and failed ones with their marks. Hidden objectives never appear. A change flashes "Objective complete" or "New objective". Its view is behind a small `MissionView` interface, as `CoachView` is.
- **Comms line.** Each `missionSay` shows the speaker plate, the name and the line in the panel's head for about 8 seconds, newest first. The previous few lines can be expanded.
- **Win and lose.** On `gameOver` with cause `'mission'`, the panel becomes a result card in the challenge result-card pattern: Mission complete or Mission failed, the objectives with their marks, the time and the difficulty, and the buttons Restart mission, Campaign, Keep watching and End game. The score screen gets one line, as the guided game's does (`scoreModel.ts` gains the `'mission'` cause).
- **Progress.** `gen.2050.campaign` = `{ v: 1, missions: { [id]: { done, difficulty, bestTime, at } } }` in `settings.ts`, with guarded load and save like `loadFirstGame`. It is written on a win and included in the existing export and import (`packages/client/tests/store/store.test.ts`).
- **Markers.** `html[data-mission]` = `<id>:playing | won | lost`. The panel carries `data-objectives` (`id:state,…`).
- **Tooltips.** Every new button has a `title`, and the new screens are added to `tooltips.test.ts`.

## 5. Mission 1.1 "Landfall"

**Match.**
- First Light (`s1-first-light`, unchanged), cash $10,000, no rush for 6 minutes, superweapons none.
- Slot 1 is Argent, Standard general, start 1, team 1.
- Slot 2 is a Kiln AI, Standard general, start 2, team 2. Its level follows the difficulty (easy, normal or hard), with the existing Easy help ladder.
- Slot 3 is a script player, "Kiln Vanguard": Kiln, team 2, in slot 2's colour.

**Areas** (world units; the map is about 2000 across): `landing` (590, 490) r 350 · `eastRidge` (1490, 830) r 120, the flank lane's far point · `kilnYard` (1410, 1510) r 400. The validator checks that each area is passable, and the coder adjusts any centre it refuses.

**Placed at the start:** team `landingParty` for slot 1 at `landing`, 2 Wardens and 1 Lancer.

**Spawned:** team `probe` for slot 3. Levies: 3, 5 or 7 (easy, normal, hard). Rams: 0, 1 or 2.

**Objectives:** `establish` (primary, active) · `mesh` (optional, hidden) · `hold` (primary, hidden) · `break` (primary, hidden).

**Triggers** (in file order):

| id | when | do |
|---|---|---|
| `intro` | time ≥ 2 s | say `intro` |
| `established` | owns 1 Fusion Plant, 1 Depot and 1 Muster Point (finished) | `establish` complete · `mesh` active · say `mesh` |
| `meshUp` | `mesh` is active, and slot 1 owns 1 Relay Pylon | `mesh` complete |
| `probe` | any of: `establish` complete, time ≥ 300 s | spawnTeam `probe` at `eastRidge` · orderTeam `probe` attackMove to `landing` · `hold` active · say `probe` |
| `held` | `hold` is active, and `probe` is destroyed | `hold` complete · `break` active · say `break` |
| `won` | slot 2 defeated | `break` complete · say `won` · end win |
| `lost` | slot 1 defeated | say `lost` · end lose |

**Words** (`content/campaign/words/landfall.md`, `kind: cards`). The keys are `landfall.brief`, `landfall.objective.<id>`, `landfall.say.<line>` and `landfall.debrief.win|lose`. The speakers are in `people.md`. Gist, in original text:
- **brief** (Halloran): The treaty lapsed at midnight. By dawn a Kiln foundry crew was dug in on First Light's south-east ridge, beside a grid relay that belongs to nobody. We land, we build, and we show them the coalition keeps the peace here.
- **intro** (Halloran): Landfall confirmed. Power and a supply line first, before Kiln notices us.
- **mesh** (Varga): Our units shoot farther inside the Mesh. Put a Relay Pylon near the Hub and I'll carry it forward.
- **probe** (Varga): Movement on the east ridge. Kiln infantry, coming straight for the landing.
- **break** (Halloran): That was a test, and they failed it. Their yard is south-east. Take it apart.
- **won** (Varga): Odd. The relay on the ridge is drawing power, and nobody switched it on. This line plants Act 1's thread.
- **lost** (Halloran): We've lost the landing. Everyone back to the ships.
- **objectives**: Establish the landing: build a Fusion Plant, a Depot and a Muster Point. · Extend the Mesh: build a Relay Pylon. · Hold the landing: destroy the Kiln probe. · Destroy the Kiln landing yard.

Where the guided game's words fit (`content/help/u2050/first-game.md`: power, depot, barracks), the objective hints adapt them.

## 6. Tests

Riskiest surfaces, so test them hardest: `core/world.ts` `step` and `applyCommand` (every game), `victory/index.ts` (every game's end), `SimHost.buildWorld` (every start and load), and `Shell2050.launch` (every 2050 start).

**Sim, fast suite** (`packages/sim/tests/mission/`, fixture ruleset, a synthetic mission in `packages/sim/scenarios/synthetic/mission-*.json`; scenario format v6 gains an optional `mission`):
- Each condition is true and false on hand-built state. In particular, `teamDestroyed` is false before the spawn, and `owns` ignores a structure still under construction.
- Each action does what it says. A trigger fires once, in file order. An orderTeam after a spawn lands on the next tick.
- **Break the protection:**
  - A player-sourced `mission.end` is rejected `missionOnly`, and the game is not over. Removing the gate in `applyCommand` makes this test fail (show it red).
  - A controller issuing `mission.*` throws.
  - The director's view is guarded like a controller's.
- **Replay equivalence:** the director's log, replayed with the director off, gives the same `hash()` every tick.
- **Persistence:**
  - `captures.test.ts` passes over the new sources.
  - `conformance.test.ts` passes the mission scenario at four checkpoints.
  - **Mutation:** omitting the director's state from the checkpoint fails, naming the path under `kernel.director`. Omitting `ws.mission` objectives fails at the restore hash.
- **Non-mission hashes:** every existing synthetic, Zero Hour and u2050 scenario passes on its recorded hash with no re-record. `test-saves --check --replay` passes without regenerating the test saves. If either moves, stop: the change is not hash-neutral.

**Validator** (`packages/packs/tests/mission.test.ts`): the committed `landfall.json` validates. Each broken variant is refused, naming its path: unknown area, team, template or words key; a duplicate id; no win; no lose; an area off the map; a human not at slot 1; a script player with a start; a negative count; an unknown condition type.

**1.1 headless** (`apps/game/tests/campaign/landfall.headless.test.ts`, on `tests/slow-tests.txt`). It runs through `SimHost` on the page's start path (`scripts/testSaves/lib.ts`, First Light compiled by map kit):
- **Win.** Easy, slot 1 under `autopilot: 'hard', autopilotHuman: true`, plus driver attack-moves on `kilnYard` every 60 s if the autopilot alone does not finish. It must reach `gameOver` with cause `mission` and winners `[1]` within 35 game-minutes, with `establish`, `hold` and `break` complete.
- **Loss.** Hard, slot 1 idle. The probe spawns at exactly tick 9000 (300 s), `establish` is never complete, and the mission ends lost with winners `[2]`.
- **Save and load.** Save one tick after the probe spawns. Restore by checkpoint and by replay into two worlds. Both give equal `hash`, equal `controllersHash` and an equal `UiState.mission`. Continuing 300 ticks gives the same hashes.
- **Frozen-gate guard.** A short u2050 scenario `packages/sim/scenarios/u2050/mission/landfall-probe.json` (to tick 9300) records its hashes, so the frozen gate guards mission determinism.

**Client** (`apps/game/tests/theme2050/campaign*.test.ts`):
- The panel model from `MissionView`: hidden objectives are absent and primary ones come first.
- The briefing defaults to Easy.
- `?mission=` parsing.
- The store's guarded load and the export round trip.
- `tooltips.test.ts` covers the new screens.

**Browser walkthrough** (tester, QA server on 7120 to 7139, Agent Brave, real clicks):
- Campaign → briefing → Start, then build the three structures and watch `establish` complete.
- Defeat the probe, then destroy the yard: Mission complete, and the Campaign screen shows 1.1 done.
- Quicksave after the probe appears, reload the page, F9: same tick and hashes, and the panel shows the same states.
- Restart from a lost run.
- `window.__tips.missing()` stays empty.
- Log the result to `logs/verification.log`.

**Done when:**
1. 1.1 plays from the menu to Mission complete and to Mission failed in the browser.
2. A mid-mission save loads by checkpoint with equal hashes and the panel intact.
3. A forged `mission.*` command is refused.
4. The frozen gate is green with no hash re-recorded.
5. The validator guards every committed mission.

## 7. Work units

| WU | What | Files owned (nobody else edits them) | Seat | Size | Depends on |
|---|---|---|---|---|---|
| **0 Contract** | Types and `compileMission`. `contracts.ts` additions: `SimConfig.mission`, the three commands, the two events, `missionOnly`, `VictoryCause 'mission'`, `MissionView`, `World.setDirector` and `mission()` as optional members, and `VictoryService.declare?`. Protocol types. `packages/sim/src/mission/index.ts` with stub exports that throw. `docs/formats/mission.md` | `packages/packs/src/mission.ts`, `packages/packs/src/index.ts`, `packages/sim/src/contracts.ts`, `packages/sim/src/mission/index.ts` (stub), `apps/game/src/sim/protocol.ts` (types only), `docs/formats/mission.md` | coder | 1 d | none; **lands first** |
| **A Director** | Section 3 in full: director, conditions, actions, handlers, placement, kernel slot, `applyCommand` gate, hash tags, victory `declare`, read-only view, scenario v6 `mission`, synthetic scenarios, sim tests | `packages/sim/src/mission/**`, `core/world.ts`, `core/readonlyView.ts`, `persist/checkpoint.ts` (kernel record type), `victory/index.ts`, `scenario/run.ts`, `packages/sim/src/index.ts`, `packages/packs/src/simScenario.ts`, `packages/sim/tests/mission/**`, `packages/sim/tests/persist/conformance.test.ts`, `packages/sim/scenarios/synthetic/mission-*.json` | coder, **Risky** (verifier) | 5 d | 0 |
| **B1 Host** | `SimHost.buildWorld` (mission, script players, placement, director, `missionFact`, slot-only stats), `rulesSkirmishOf` mission, `App.beginRulesSkirmishOn` option, save `start.mission` carry, replay check, `docs/formats/save.md` row | `apps/game/src/sim/simHost.ts`, `apps/game/src/sim/rulesSkirmish.ts`, `apps/game/src/app.ts`, `apps/game/src/save/**`, `scripts/testSaves/lib.ts`, `docs/formats/save.md`, `apps/game/tests/simHostMission.test.ts` (new) | coder | 2 d | 0 (A's stubs until A lands) |
| **C Content** | `landfall.json`, its words and `people.md`, the validator, `npm run mission -- validate`, the content check over missions, validator tests | `content/campaign/**`, `packages/packs/src/missionValidate.ts`, `packages/packs/tests/mission.test.ts`, `tools/mission/**`, `tools/content/content.ts` (check step), `package.json` (one script line) | coder | 2 d | 0 |
| **B2 Screens** | Campaign menu entry and screen, briefing, objectives panel with comms line, result card, score line, `startMission`, mounting on load, `?mission=`, progress store, words loader, tooltips, client tests | `apps/game/src/ui/theme2050/campaign/**` (new), `ui/theme2050/shell.ts`, `screens/mainMenu.ts`, `directStart.ts`, `scoreModel.ts`, `challenges/types.ts` (`RunKind`), `shell.css`, `apps/game/src/settings.ts`, `apps/game/tests/theme2050/campaign*.test.ts`, `tooltips.test.ts` | designer | 3 d | 0; plays end to end after B1 |
| **D Integration** | 1.1 headless win, loss and save/load; the u2050 landfall scenario with recorded hashes; slow-list entry; fixes the integration surfaces | `apps/game/tests/campaign/**`, `packages/sim/scenarios/u2050/mission/**`, `tests/slow-tests.txt` | coder | 1.5 d | A, B1, C |

**Order and parallelism.**
1. WU0 lands first.
2. **A, B1 and C run in parallel** (three coders, no shared file).
3. B2 starts when the first of them lands, normally C, so no more than three run at once.
4. D starts when A, B1 and C have landed. QA runs on D's tree after B2 merges, then the verifier on the whole track.

If a later unit needs a contract change, it goes back through WU0's files and is made by A's owner. About 14.5 agent-days, 7 to 8 days of wall time.

## 8. Gates

- **While fixing:** `npx vitest run` on the files changed or failing, plus `npm test` on hoth. When hoth is loaded, run `scripts/gate-remote.sh HEAD fast` on kamino instead.
- **Before each unit lands on `track/campaign`, and before the track lands on main:** commit, then `scripts/gate-remote.sh HEAD frozen` (typecheck, content check including missions, u2050 scenarios, `test-saves --check --replay`), plus the fast suite green (`npm test` on hoth, or `gate-remote.sh HEAD fast`). The full suite runs nightly on main.
- **WU A** (risky: sim hashes and saves): the verifier, plus the break-the-protection and mutation proofs in section 6 shown red then green. **No scenario hash is re-recorded and no test save is regenerated** in this landing; if the gate wants either, the change is not hash-neutral.
- **The track:** one browser walkthrough by the tester, as in section 6.

## 9. Later phases (from campaign-2050 section 7)

- **C1 rest:**
  - E2: mission layers in map kit, polygons, analyser checks.
  - E4: the per-player tech allow-list, with `allowTech` and `lockTech`.
  - E5: AI hooks (defend-only, no-expand, waves on a route).
  - E7: camera, letterbox and `camera(target)`.
  - E9: feats through the D8 judge.
  - E10: `mission explain` and `mission play`.
  - The remaining conditions: `timerDone`, `areaHas`, `objectDied`, `owns` by name, `holds`, `killed`, `powerTier`, `counter`.
  - The remaining actions: `startTimer`, `counter`, `giveMoney`, `setOwner`, `revealArea`, `forcePowerCut`, `setAiStyle`, `setAiAggression`, repeat triggers.
  - The mission board and campaign map, act cards, the mission panel in replays, and the replay list's mission names.
- **C2:** missions 1.2 to 1.5, then Act 1 on dev for solar.io to play. His notes may change the format before the other 16 missions use it.
- **C3:** Acts 2 to 4, one track per act.
- **C4:** the finale, voice, a balance pass per difficulty and the Field Manual page. Portraits come from the art track (licensing check first).

## 10. Decisions to log in `docs/decisions.md` at merge

The director's own kernel slot (not a controller) · director commands as `'ai'` with a `missionOnly` gate · the mission ends only through `declare` · script players instead of E5 for 1.1 · the compiled mission inline in `SkirmishSetup.mission` · areas in the mission file, maps untouched · E4 deferred past 1.1.

**Open questions.** None blocks the build. Defaults:
1. The `mesh` objective is optional, so the win never waits on it.
2. Difficulty maps the AI slot one to one (Easy AI with Easy help) and scales the probe's size.
3. A mission replay plays without the panel until the replay work in C1.
