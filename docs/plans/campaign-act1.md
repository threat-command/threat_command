# Campaign: build plan for Act 1 (missions 1.2 to 1.5)

Dec 20, 2026 · build plan for design phase C2 · design: `docs/plans/campaign-2050.md` (section 4.1 mission table, section 10 decisions as logged in `docs/decisions.md` 2026-12-20) · phase 1: `docs/plans/campaign.md` (framework and 1.1, on main at fe0dc6f72) · originality: `docs/plans/2050-originality.md` §2

**Recommendation: ready to implement.** Four missions (1.2 The Ford, 1.3 Pine Recon, 1.4 Lift, 1.5 Dark Harbour) on top of the phase-1 director, plus exactly the engine pieces they need: two conditions, five actions, two director commands, placed structures, a player with no base, script players with their own colour and team routes. The Act 1 mission board, visible timers, a camera pan and the general pick finish the screens. There is one contract unit, then three parallel tracks on disjoint files. None of the four missions needs the skirmish AI hooks (E5), the tech allow-list (E4), map-kit mission layers (E2) or an area reveal. Section 1 says why. One phase-1 defect is fixed on the way: mission units are created without `buildComplete` (section 1, row 1).

**Only solar.io can decide: nothing.** Every choice below takes the safer option and is recorded in section 1. If solar.io's play of Act 1 changes the format, that is the point of C2 (design section 7).

**Out of this landing:** E2 map-kit layers and polygons, E4 tech allow-list, E5 AI hooks, feats (E9), letterbox and input hold (the rest of E7), `revealArea`, `setOwner`, `giveMoney`, `setAiStyle`, counters, repeat triggers, the mission panel in replays, the multi-act campaign map, portraits and voice. Acts 2 to 4 (C3) pick these up when a mission needs them.

## 1. Where the design meets the code

| # | The design says | The code says | This plan |
|---|---|---|---|
| 1 | Placed and spawned mission units behave like any unit | `createUnits` calls `world.create` with no `buildComplete` (`packages/sim/src/mission/place.ts:22`). Every other creation path calls it: `debug.spawn` (`core/world.ts:841`), map objects (`setup/mapObjects.ts:91`), the start units (`setup/skirmish.ts:117`, `:132`), object creation lists (`ocl/runtime.ts:270`). Special powers are switched on in `onBuildComplete` (`power/modules/index.ts:262`), and the Conductor's drones come from it (`ocl/spawn.ts:33`). So Landfall's placed Wardens never had their abilities, and a placed Conductor would have no drones. | **Fix it in T1, as its own commit**: placed and spawned units go through `world.buildComplete`. This moves Landfall's hashes, so `packages/sim/scenarios/u2050/mission/landfall-probe.json` is re-recorded **in that commit only**, with the event log compared to the old one. Everything else in T1 must leave the Landfall probe unchanged. |
| 2 | Commando, no base (1.3); escort (1.4) | `startSkirmish` always places the faction's start building and units unless the faction has none (`setup/skirmish.ts:103-141`, the null path `:111`). The host lines up `started[i]` with `slots[i]` and takes the camera focus from `started[0].building` (`apps/game/src/sim/simHost.ts:497-510`). | The human player may say `base: "none"`. The sim's `SkirmishPlayerSpec` gains `bare?: true`, and `startSkirmish` returns `{ building: null, units: [] }` for it, the same as the null path, so the indexes still line up. Without the flag nothing changes. The host focuses the camera on the area of slot 1's first placed group. |
| 3 | "All lost" ends a commando mission | A player who never owned a counting structure is never armed and never defeated (`victory/index.ts:9-10`, `:125-129`). `playerDefeated(1)` can never be true for a bare player. | A bare player's loss is `teamDestroyed` on its strike group. The format doc says so. Each mission's headless loss test proves that its loss path fires. |
| 4 | Missions with only the player and script sides (1.3, 1.4, 1.5) | `mission.end` win names slot 1 and its allies, lose names the hostile slot players (`mission/handlers.ts:9-15`). With one slot player, a loss declares no winner at all. `missionSetup` closes every unused start (`campaign/model.ts:55-84`). | **One-slot missions are allowed.** A loss with no hostile slot player declares `[]`. The host test proves that a one-slot game starts, ends with cause `mission`, shows defeat for a loss, and reports stats for slot 1 only. A dormant AI slot was rejected: it adds a controller that does nothing and an extra player for the victory service to count. |
| 5 | The machines (Null Directive) appear in Act 1 (1.4 sighting, 1.5 relay site) | A script player must take `colorOf` a slot player (`missionValidate.ts:109-113`, host throws at `simHost.ts:194`). 1.3 to 1.5 have no Kiln or Null Directive slot to borrow a colour from. | A script player gives **either `colorOf` or `color`** (a palette index). The validator and `missionPlayers` accept both. |
| 6 | Waves "attack-move along a route" (E5) | An `attackMove` or `move` with `queue: true` already joins the unit's order queue (`contracts.ts:765-766`, `ai/group.ts:78`, `:88`). Script players have no AI that would take their units over (phase-1 decision 1.4). | **No E5.** `orderTeam` gains `via: string[]` (areas). The director issues the first leg, then the rest queued, in one tick. The Kiln camp in 1.2 is an ordinary skirmish AI held by the mission's no-rush time, as Landfall does. Defend-only and no-expand stay deferred. |
| 7 | `forcePowerCut(player, seconds)` | The economy already has the brown-out hook that the Blackout uses: `economy.sabotagePower(p, until)` (`contracts.ts:2603`, `player/economy.ts:270-273`, called at `hack/blackout.ts:56-60` with `until - 1`). The state `powerSabotagedUntil` is ordinary player state (`core/players.ts:40`). | `mission.powerCut { target, seconds }` calls `sabotagePower(target, tick + seconds × 30 − 1)`, the Blackout's arithmetic. Brown-out, dark radar and `powered` defences going offline (Rail Battery, Interceptor) all come from existing code, and so does the client's brown-out display. |
| 8 | Timers (`startTimer`, `timerDone`) | Phase 1 has only absolute `time` (`mission/conditions.ts:28`). The panel reads objectives from `World.mission()` (`mission/state.ts:32`). | Timers are **world state**, not director state, so the panel can show a countdown and a replay with the director switched off still hashes the same (controllers rule R5, phase-1 section 3). `mission.timer { id, seconds }` records `{ id, end }` in `ws.mission`. `timerDone` reads the view. Timers are declared in the document (`timers: [{ id, shown }]`), so the validator can check references and the panel knows which ones to show. |
| 9 | Exact placements: camps, artillery positions, relay sites (E2 "extra placed objects") | `createUnits` scatters units around an area centre (`place.ts:14-26`), which is wrong for buildings. Map objects are created complete at an exact point (`mapObjects.ts:85-91`). | A new document list, `objects: [{ team, owner, template, at: [x, y], yaw? }]`, is created at the exact point, complete, and recorded in its team, before the unit groups. **The maps stay untouched**, as in phase-1 decision 1.9. E2 stays deferred. |
| 10 | Generals: the act's three generals in turn, then the player's pick in the last mission (decision 9) | Argent's generals each give up units: Skyward gives up Vigil, Longbow and Kite; Hardlight gives up Comet and Shade; Netrunner gives up Vigil and Needle (`content/help/u2050/factions/argent.md:26`, `:38`, `:51`). 1.3 teaches Kite and Shade, and 1.4 teaches Comet. | **1.2 Hardlight, 1.3 Netrunner, 1.4 Skyward, 1.5 the player's pick.** This is the only order in which no mission hands the player a unit its general gives up. The human `general` may be `"pick"`. `compileMission(doc, difficulty, general?)` resolves it, and `MissionStart` carries the choice, so a save or replay rebuilds the same mission. |
| 11 | Tech by mission (E4); 1.4 teaches Mender and Comet | E4 would go in `canBuild` (`commands/availability.ts:184-191`), the hot path for every build, AI included. | **E4 stays deferred to Act 2** (2.1 is the first mission that cannot work without it). 1.2 and 1.5 give the player the whole roster of their general, as 1.1 does. 1.3 and 1.4 have no base, so the player meets Kite, Conductor, Shade, Mender and Comet as **given units**. Rejected for 1.4: a base escort. It needs E4 to keep the lesson focused, and it makes the convoy's timing depend on the player's economy. |
| 12 | "Find" the artillery (1.3); "team reached area" (1.4) | The vision service has no area reveal, only `revealAll` (`contracts.ts:2750`), and vision is hashed (M6-D10). | One new condition, **`areaHas`**: live, finished objects of a player or of a team inside an area, at least `count`. "Found" means a slot-1 unit reached the position. No new vision API. |
| 13 | `camera(target)` is a client event (design 6.1) | The client already has `app.centerCamera(x, y)` (`apps/game/src/main.ts:105`), and mission events reach `MissionRun` (`campaign/run.ts:64`). | `camera { to: area }` emits `missionCamera { x, y }` through the director's `mission*` emit (`core/world.ts:535`). The run pans to it. No letterbox and no input hold. Since 2026-12-22 the page answers it with a radar mark, not a pan: a view that jumps mid-battle takes the fight from the player. |
| 14 | Every new byte keeps old games hashing the same | `writeMissionState` writes a fixed layout (`mission/state.ts:20-29`), and the director's `writeHash` too (`director.ts:41-48`). `compileMission` builds an explicit body (`packages/packs/src/mission.ts:144-157`), and the compiled JSON feeds the mission hash. | **Present only when used**: `compileMission` omits a new field when it is empty, the state hash writes the timer block behind a tag only when the mission declares timers, and a held order writes `via` only when it has one. Proofs: Landfall's compiled `hash` is pinned in a test, and the probe scenario is unchanged before row 1's commit. |

## 2. Each mission's needs: what exists and what is new

"Exists" cites phase-1 code on main. "New" is built in this landing (section 3).

| need | 1.2 | 1.3 | 1.4 | 1.5 | exists / new |
|---|---|---|---|---|---|
| say, objective swap, flags, `any`, end | ✓ | ✓ | ✓ | ✓ | exists: `mission/actions.ts:47-70`, `conditions.ts:25-50` |
| absolute `time` | waves | | | | exists: `conditions.ts:28` |
| `owns` | | | | | exists: `conditions.ts:30-37` (not used by 1.2 to 1.5) |
| `teamDestroyed` | outpost lost | strike lost, battery silenced | convoy lost | relay site broken | exists: `conditions.ts:38-41`; members recorded `handlers.ts:25` |
| `playerDefeated` | slot 1 or 2 | | | slot 1 | exists: `conditions.ts:42-43` (never true for a bare player, row 3) |
| `spawnTeam` at an area | waves, relief | | convoys, ambushes, Comets | waves | exists: `actions.ts:49`, `handlers.ts:18-26` |
| `orderTeam` move, attackMove, guard | ✓ | guards | ✓ | ✓ | exists: `actions.ts:30-41`, `:53-56` |
| `orderTeam` with a route `via` | fords and bridges | | causeways | dykes | **new** (row 6) |
| `areaHas` (player or team in an area) | | three positions | convoy arrived, ambush points | | **new** (row 12) |
| `startTimer` / `timerDone`, shown in the panel | relief | dawn deadline | convoy departures | warning, power back, waves | **new** (row 8) |
| `powerCut` | | | | 4 minutes | **new** (row 7) |
| `camera` | relief | | convoy | relay site | **new** (row 13) |
| placed structures (`objects`) | ford outpost | battery positions | relay structures | defences, relay site | **new** (row 9) |
| human with no base | | ✓ | ✓ | | **new** (row 2) |
| one slot player | | ✓ | ✓ | ✓ | **new** in the host and in `missionSetup` (row 4) |
| script player with its own colour | | Kiln | Kiln, machines | machines | **new** (row 5) |
| AI slot with no-rush | Kiln camp | | | | exists: `setup.noRushMinutes`, `aiplayer/noRush.ts` |
| general per mission / pick | Hardlight | Netrunner | Skyward | pick | per-mission general exists (`model.ts:72`); **pick is new** (row 10) |
| units placed with powers and drones | | Conductor | Mender | | **fix** (row 1) |

## 3. The additions (WU0 pins the types, T1 builds them)

**Document (`gen.mission/0`, still version 0; every field optional and absent when unused):**
- Human player: `base?: 'none'`, and `general` may be `"pick"`.
- Script player: `color?: number` instead of `colorOf`.
- `timers?: { id: string; shown: boolean }[]`. A shown timer's label is the words key `<words>.timer.<id>`.
- `objects?: { team: string; owner: Slot; template: string; at: [x: number, y: number]; yaw?: number }[]`.
- `after?: string[]`: the mission ids that must be won first. The board reads it. It is **not compiled**, so it never reaches the sim or the hash.
- Conditions:
  - `{ type: 'areaHas'; area: string; player?: Slot; team?: string; count: number }`, with exactly one of `player` and `team`. It counts live, finished objects inside the circle; aircraft overhead count.
  - `{ type: 'timerDone'; timer: string }`, false until the timer has been started.
- Actions:
  - `{ type: 'startTimer'; timer: string; seconds: Scaled }`. Starting a running timer restarts it.
  - `{ type: 'powerCut'; player: Slot; seconds: Scaled }`.
  - `{ type: 'camera'; to: string }`.
  - `orderTeam` gains `via?: string[]`, allowed only with `move` and `attackMove`.

**Sim (`packages/sim/src/contracts.ts`):**
- Commands `mission.timer { player: 0, timer, seconds }` and `mission.powerCut { player: 0, target, seconds }`. Both fall under the existing prefix gate, `missionOnly` (`core/world.ts:308`), and controllers already throw on `mission.*` (`:554`).
- Event `missionCamera { x, y }`, which is not hashed.
- `MissionWorldState.timers` and `MissionView.timers: { id, end }[]`.
- `SkirmishPlayerSpec.bare` lives in `setup/skirmish.ts` and belongs to T1.

**Host and protocol:**
- `UiState.mission.timers`.
- `MissionStart` gains `general?` (a pick).
- `compileMission(doc, difficulty, general?)`.

**Hashes:**
- Timers are folded into `hash()` inside the mission block, behind a tag, only when the mission declares timers.
- A power cut is player state that is already hashed.
- A route is held-order state, written only when present.
- A world without a mission writes no new byte. A mission that uses none of the new fields writes the same bytes as before.

## 4. The four missions

Content briefs. The content coder places the areas (the validator checks that each centre is passable and inside the map), picks the exact templates from the roster, and tunes the numbers until the headless tests pass. Ids and files: `content/campaign/act1/<id>.json` and `content/campaign/words/<id>.md`. Every mission is `after: ["landfall"]` except 1.5, which is `after: ["ford", "pine-recon", "lift"]`. The default difficulty is Easy, as for 1.1.

**1.2 The Ford (`ford`), Calder Ford, Hardlight.** This mission teaches objectives that change mid-mission.
- **Players.** Slot 1 is Argent at start 1. Slot 2 is a Kiln AI at start 2 across the river, whose level follows the difficulty. Slot 3 is a script player, "Kiln Vanguard", `colorOf` 2.
- **Setup.** No-rush runs until the relief arrives (about 9 minutes), and the AI builds behind it. A ford outpost for slot 1 is placed at the west ford (a few defences and a Fusion Plant).
- **Script.**
  - Timer `relief` (shown) runs about 9 minutes, scaled by difficulty.
  - Vanguard waves come at fixed times. Each crosses a ford or a bridge on a `via` route and attack-moves to the base. Their size is scaled.
  - When `relief` ends, a relief column is spawned for slot 1 at the west road, with a camera pan and a say line. `hold` completes and `cross` ("destroy the Kiln camp") becomes active.
  - The win is slot 2 defeated. The loss is slot 1 defeated.
- **Optional objective.** `outpost`: the ford outpost still stands when the relief arrives.

**1.3 Pine Recon (`pine-recon`), Hollow Pines, Netrunner.** This mission teaches Kite, Conductor drones and Shade.
- **Players.** Slot 1 is Argent, `base: "none"`, and the only slot. A script player, "Kiln Battery", has its own `color`.
- **Setup.** The strike group is placed at `drop`: Kites, Conductors and a few Wardens, plus one Shade. The Shade flies at once and does not reload, because it has no Flight Deck (`ai/jet/index.ts:43`, `ai/jet/config.ts:21`). The briefing says it has one strike. Three battery positions (`posA` to `posC`) are placed `objects` with guards ordered to guard.
- **Objectives.** `findA` to `findC` are primary. Each completes on `areaHas(player 1, posX, 1)` with a say line. `silence` is optional: every battery team destroyed.
- **Script.**
  - The win comes when all three `find` objectives are complete.
  - Timer `dawn` (shown) runs about 12 minutes, scaled. When it ends, the open finds fail and the mission is lost.
  - `teamDestroyed(strike)` loses.

**1.4 Lift (`lift`), Saltreach, Skyward.** This mission teaches Mender and Comet, and is the first sight of the machines.
- **Players.** Slot 1 is Argent, `base: "none"`, and the only slot. The script players are "Evacuees" (Argent, team 1, `colorOf` 1), "Kiln Raiders" (own colour) and "Machines" (Null Directive, own colour, its own team, so hostile to both).
- **Setup.** The escort force, with Menders, is placed at the player's quay.
- **Script.**
  - Convoys `c1` to `c3` are spawned for Evacuees one after another, on timers and when the previous convoy arrives. Each moves `via` the causeways to `harbour`.
  - Each convoy's objective completes on `areaHas(team cX, harbour, 1)`.
  - Ambushes spawn when a convoy enters `ambush1`, `ambush2` and so on (`areaHas(team cX, …)`).
  - A pair of Comets arrives as reinforcements at a set time.
  - A placed machine relay cluster with a few machines stands off the route. A say line plays when a slot-1 unit reaches `relayView`.
  - The loss is `teamDestroyed(cX)` while objective `cX` is active (one trigger per convoy, so a convoy that has arrived can no longer lose the mission). The win comes when all three are complete.

**1.5 Dark Harbour (`dark-harbour`), Marrowdyke, the player's pick.** This mission teaches power and defences.
- **Players.** Slot 1 is Argent at start 1, with a normal start plus placed harbour defences and Fusion Plants. A script player, "Machines", has its own colour.
- **Setup.** The relay site in a far quarter is placed `objects`, including a machine power source, so that breaking the site also starves the machines (the Null Directive runs tiered brown-outs, `upkeep/index.ts:1-9`).
- **Script.**
  - Timer `fault` (shown) runs about 5 minutes, scaled. When it ends: `powerCut(1, 240)`, timer `power` (shown, 240 s), wave timers at 0, 60, 120 and 180 s, each spawning machine frames `via` the dykes, and a camera pan.
  - When `power` ends, `hold` completes and `break` becomes active, with a camera pan to the relay site.
  - The win is the relay team destroyed. The loss is slot 1 defeated.
  - If an idle player cannot lose on Hard, the content coder adds a late wave until the loss test passes.

**Words.** Each mission has:
- a brief, an objective title and hint for each objective, the say lines, the timer labels for shown timers, and a win and a lose debrief;
- speakers from `people.md` (Halloran, Varga; one new Argent speaker at most, such as a convoy officer for 1.4);
- original text in the style of `landfall.md`.

The thread is planted in 1.1's last line and pulled through the act: relays nobody ordered (1.2), machines seen building them (1.4), the brown-out (1.5). Act 1 ends with Argent's fleet grounded (design 3.1).

## 5. Screens (Act 1)

All in `apps/game/src/ui/theme2050/campaign/`. The look follows phase 1.

- **Mission board.**
  - The Campaign screen's Act 1 shows 1.1, then 1.2, 1.3 and 1.4 together as "any order", then 1.5.
  - A card is Locked (with "Win 1.1 first" or "Win 1.2, 1.3 and 1.4 first"), Open, Next or Done, from `after` and the progress store. There is no store change: progress is already per mission.
  - Each card shows its default difficulty and the best result.
  - `?mission=` links still open any mission (QA and links), as today.
  - "Act 1 continues in a later update" goes away once 1.5 exists.
- **Briefing.**
  - A mission with `general: "pick"` shows a general choice (Standard, Skyward, Hardlight, Netrunner, defaulting to Standard) next to the difficulty. `startMission(id, difficulty, general)` and `missionStartOf` pass the same choice, so the setup and the start agree.
  - `?mission=…&general=` sets it.
  - A bare mission's briefing says "No base: you command only the units you are given".
- **Objectives panel.**
  - Shown timers appear as a countdown row (label and m:ss) under the objectives, from `UiState.mission.timers` and the tick.
  - A timer at zero leaves the panel, and its "time up" is said by the mission's own lines.
  - The panel carries `data-timers` (`id:secondsLeft,…`) for QA.
- **Camera.** `MissionRun` pans the camera on `missionCamera`. At the start of a bare mission the camera is already on the strike group (host focus, row 2).
- **Result card.** Winning 1.5 adds "Act 1 complete" and a Campaign button that opens the board.
- **Tooltips.** Every new control has a `title`, and the new states are added to `tooltips.test.ts`.

## 6. Tests

**Riskiest surfaces, so test them hardest:**
- `setup/skirmish.ts` `startSkirmish`, which runs at every game start;
- `mission/state.ts` and `director.ts` hash writes, which affect every mission save;
- `SimHost.buildWorld`, which runs at every start and load;
- `compileMission`, whose output is the mission hash in every mission save.

**Sim, fast suite** (T1: `packages/sim/tests/mission/`, synthetic `packages/sim/scenarios/synthetic/mission-*.json`):
- Each new condition and action is checked true and false on hand-built state:
  - `areaHas` ignores dead, dying and under-construction objects;
  - `timerDone` is false before a timer starts and true on exactly the end tick;
  - a route issues one order now and the rest queued, in the same tick;
  - `powerCut` turns a `powered` defence offline and back on, on the Blackout's ticks;
  - `bare` places nothing and keeps the slot indexes;
  - a placed object is complete, and a placed power source powers a placed defence.
- **Break the protection.** A player-sourced `mission.timer` and `mission.powerCut` are refused with `missionOnly`. Removing the gate (`core/world.ts:308`) makes both tests fail; show them red.
- **Replay equivalence.** A mission with a timer, a power cut and a route, replayed from its log with the director off, gives the same `hash()` every tick.
- **Persistence.** `captures.test.ts` passes. `conformance.test.ts` passes a timer and power-cut mission at four checkpoints. **Mutation:** dropping `ws.mission.timers` from the checkpoint fails at the restore hash.
- **Hash neutrality.** Every synthetic, Zero Hour and u2050 scenario passes on its recorded hash, and `test-saves --check --replay` passes without a regenerate. Landfall's compiled `hash` equals its main value (WU0 test). `landfall-probe` is unchanged until the `buildComplete` commit, which alone re-records it (row 1).
- **buildComplete.** A placed Warden has its ability ready on its normal timer, and a placed Conductor has its drones.

**Host** (T1, `apps/game/tests/simHostMission.test.ts`): a one-slot bare mission starts with the focus on the strike group. A loss ends with cause `mission`, defeat for slot 1 and stats for slot 1 only. A `color` script player wears that colour.

**Validator** (T2, `packages/packs/tests/mission.test.ts`): the five committed missions validate. Each broken variant is refused, with its path:
- an unknown timer, or a `timerDone` whose timer nothing starts;
- `via` on `guard`;
- `areaHas` with both or neither of `player` and `team`;
- an object off the map or on ground nobody can walk on;
- a script player with both or neither of `colorOf` and `color`;
- `"pick"` on a non-human player;
- a bare human with no placed group;
- a shown timer with no label card.

The content check refuses an `after` that names no committed mission or names a later act.

**Mission headless** (T2, `apps/game/tests/campaign/<id>.headless.test.ts`, all on `tests/slow-tests.txt`). The Landfall helper is generalised into `missionHost.ts`, and Landfall's tests keep passing on it. For each mission:
- **Win.** On Easy, the autopilot (missions with a base) or a scripted driver (bare missions: fixed move orders through the positions, or the escort shadowing the convoy) reaches `gameOver` with cause `mission`, winners including 1, and every primary objective complete, inside a stated limit.
- **Loss.** On Hard with slot 1 idle, the mission ends lost by its intended path:
  - 1.2 by base loss;
  - 1.3 on the exact `dawn` tick;
  - 1.4 by the first convoy destroyed;
  - 1.5 by base loss during or after the cut.
- **Save and load.** For 1.3 (a running timer) and 1.5 (mid-cut): checkpoint and replay loads equal the live game's `hash`, `controllersHash` and `UiState.mission`, and stay equal for 300 more ticks.
- **Frozen-gate guard.** A short u2050 scenario per mission in `packages/sim/scenarios/u2050/mission/` (to the first wave, the first find, the first convoy departure and the cut) records its hashes, so the frozen gate guards each mission's determinism.

**Client** (T3, `apps/game/tests/theme2050/campaign*.test.ts`):
- the board's lock states from `after` and the progress store;
- the any-order group;
- the general pick reaches `MissionStart` and the setup;
- the timer row and `data-timers`;
- `?general=` parsing;
- `missionSetup` for a one-slot bare mission;
- `tooltips.test.ts`.

**Browser walkthrough** (tester, QA server on 7120 to 7139, Agent Brave, real clicks; full wins are proven headless, and solar.io's own play is the point of C2):
- the board locks and unlocks (the store is seeded through the export/import screen);
- for each mission, its signature moment:
  - 1.2: the relief arrives and the objective swaps;
  - 1.3: the first find, and the timer counting down;
  - 1.4: the first convoy arrives;
  - 1.5: the cut and the defences going dark, then the power coming back;
- reaching each result card through the QA hooks (`debugCommand`, `killStructures`);
- 1.5 with a picked general;
- a quicksave mid-cut, then reload and F9: same timers and states;
- `window.__tips.missing()` empty;
- the result logged to `logs/verification.log`.

## 7. Work units and tracks

| Unit | What | Files owned (nobody else edits them) | Seat · risk | Done when | Depends on |
|---|---|---|---|---|---|
| **WU0 Contract** | Section 3 types, all optional so main typechecks alone. `compileMission` with `general` and absent-when-empty. Contract additions, protocol type, format doc. Landfall hash pin test. | `packages/packs/src/mission.ts`, `packages/packs/src/index.ts` and `sim.ts` exports, `packages/packs/tests/missionCompile.test.ts` (new), `packages/sim/src/contracts.ts`, `apps/game/src/sim/protocol.ts` (types), `docs/formats/mission.md` | coder · ordinary | Typecheck green. Landfall compiles to its main hash. Frozen gate green with no hash moved. | none; **lands first** |
| **T1 mission-sim** | Rows 1-9, 12-14 in the sim and host: `areaHas`, `timerDone`, `startTimer`, `powerCut`, `camera`, routes, placed `objects`, `bare`, script `color`, one-slot host, `buildComplete` fix (own commit), sim and host tests | `packages/sim/src/mission/**`, `packages/sim/src/setup/skirmish.ts`, `packages/sim/tests/mission/**`, `packages/sim/tests/persist/conformance.test.ts`, `packages/sim/scenarios/synthetic/mission-*.json`, `packages/sim/scenarios/u2050/mission/landfall-probe.json` (row 1 commit only), `apps/game/src/sim/simHost.ts`, `apps/game/src/sim/rulesSkirmish.ts`, `apps/game/tests/simHostMission.test.ts`, `scripts/testSaves/lib.ts`; `core/world.ts` and `packages/packs/src/simScenario.ts` only if a change is unavoidable | coder · **Risky** (sim hashes, saves): verifier | Section 6 sim and host tests green. Break-the-protection and mutation shown red, then green. Hash neutrality holds. | WU0 |
| **T2 mission-content** | **a)** The four mission files, words, `people.md`, validator rules, `after` content check. **b)** `missionHost.ts`, headless win, loss and save tests, the four probe scenarios, slow-list entries, tuning. | `content/campaign/**`, `packages/packs/src/missionValidate.ts`, `packages/packs/tests/mission.test.ts`, `tools/mission/**`, `tools/content/lib/missions.ts`, `apps/game/tests/campaign/**`, `packages/sim/scenarios/u2050/mission/*.json` (not landfall-probe), `tests/slow-tests.txt` | coder · ordinary | **a)** `npm run mission -- validate` passes all five, and `npm run content -- check` is green. **b)** every headless file green when run alone, and the probe scenarios recorded. | a) WU0. b) T1 landed. |
| **T3 mission-ui** | Section 5: board and locks, general pick, timer row, camera pan, Act 1 complete, `missionSetup` for bare, one-slot and pick, client tests | `apps/game/src/ui/theme2050/campaign/**`, `apps/game/src/ui/theme2050/shell.ts`, `apps/game/src/ui/theme2050/directStart.ts`, `apps/game/src/app.ts` (camera wiring only, if the shell cannot reach `centerCamera`), `apps/game/tests/theme2050/campaign*.test.ts`, `apps/game/tests/theme2050/tooltips.test.ts` | designer · ordinary | Client tests green. Board, briefing and panel screenshots reviewed. | WU0. Plays end to end after T1 and T2a. |

**Order.**
1. WU0 lands on `track/campaign2`.
2. T1, T2a and T3 run in parallel (no shared file).
3. T2b starts when T1 lands. The verifier audits T1 while T2b runs.
4. When T2b and T3 have landed, the tester walks through on the track tree.
5. The merge owner merges to main, logs section 8's decisions, and runs `scripts/deploy-dev.sh` so solar.io can play Act 1 on dev. Production is not part of C2.

If T2 or T3 needs a contract change, it goes back through WU0's files and T1's owner makes it.

**Gates** (repo convention, AGENTS.md "When to run what"):
- **While fixing:** `npx vitest run` on the touched or failing files, plus `npm test` on hoth.
- **Before each unit lands on the track, and before the track lands on main:** commit, then `scripts/gate-remote.sh HEAD frozen` on kamino, plus the fast suite green (`npm test` on hoth, or `scripts/gate-remote.sh HEAD fast` when hoth is loaded). No per-track full run; the full suite runs nightly on main.
- **The slow list is not in frozen or fast,** so T2b also runs each mission's headless file by itself (and Landfall's again after T1's `buildComplete` commit), and logs the result.
- **T1** (director change): the verifier, plus section 6's break-the-protection and mutation proofs shown red then green.
- **Hash-moving work:** the only re-record allowed is `landfall-probe` in the row 1 commit. Anything else that moves a recorded hash or a test save means the change is not hash-neutral. Stop and fix it.

## 8. Estimate (agent time)

Phase 1 was sized at 14.5 agent-days and landed in about 3.5 hours of wall time (plan 04:27, merge 07:50 on Dec 20). Sized the same way, the real figures are:

| Unit | Agent hours |
|---|---|
| WU0 | 0.5 |
| T1 (with the verifier) | 2.5 |
| T2a | 1.5 |
| T2b (four missions × win, loss and save runs of up to 15 minutes each, plus tuning) | 3 to 4 |
| T3 | 2 |
| QA walkthrough | 1 |
| Merge and dev deploy | 0.5 |
| **Total** | **about 11 to 12** |

The critical path is WU0, then T1, then T2b, then QA and merge: **about 7 to 8 hours of wall time**, plus kamino queue waits. T2b's tuning is the uncertain part. A mission that will not lose when idle on Hard, or will not win under the driver on Easy, costs one or two more headless rounds each.

## 9. Decisions to log in `docs/decisions.md` at merge

These are the rows of section 1:
- placed and spawned mission units are build-complete (Landfall re-recorded once);
- `base: "none"` and the `bare` start;
- one-slot missions;
- script players may set their own `color`;
- routes through queued orders instead of E5;
- power cuts through `sabotagePower`;
- timers as mission world state;
- placed `objects` in the mission file, with the maps untouched;
- the Act 1 general order (Hardlight, Netrunner, Skyward, then the player's pick);
- E4 deferred to Act 2, and bare missions for the given-unit lessons;
- `areaHas` instead of an area reveal;
- `camera` as a pan only;
- every new hash byte present only when used.

## 10. Winnable on Normal (scripted player, 2026-12-21)

`apps/game/tests/campaign/act1-difficulty.headless.test.ts` plays the Act 1 missions on Normal, all but 1.1 and 1.2 (`ACT1_DIFFICULTY=easy|hard` probes the others; Hard is report-only). `act2-difficulty.headless.test.ts` does the same for 2.3 and 2.4. A scripted win shows a mission can be won, not that it feels fair.

| Mission | Normal win (game time) | Note |
|---|---|---|
| 1.1 Landfall | 11:53, by hand | real play (Kaiya, main-Dr6jobjg.js) with many Mantis; the scripted massed attack wins on some seeds only, see below |
| 1.2 The Ford | 16:43, by hand | real play (Kaiya, main-Dr6jobjg.js); the script never destroys the Kiln camp by 30:00, see below |
| 1.3 Pine Recon | 3:04 | needs the careful player (`driveCareful`); Normal has a Thresher at battery A only |
| 1.4 Lift | 6:12 | |
| 1.5 Dark Harbour | 10:36 | |
| 2.2 Rail Ghosts | 7:45 to 7:57 | changed after playtest, see below |
| 2.3 Burned Out | 2:46 | |
| 2.4 Turbine Hall | 11:52 | |

The wins in the table are each from one seed (64), so they show a win exists, not that it is dependable.

Landfall on Normal was first won at 15:56, but only on some seeds. Over seeds 64, 1, 2, 3 and 4 an army of 14 won 3 of 5 on a589f429b, and 0 of 5 on 0340c9910 after merging main (four games undecided at 30:00, one lost). An army of 24 won 1 of 5 there. The base is held every time; breaking the Kiln base is what fails.

Rail Ghosts on Normal was first won at 7:20, also by luck of the seed. Six plans (east cutting then west at 1:40, 3:55, 4:10 or 4:25; west only; west then east at 4:50) over the same five seeds won 2, 1, 1, 0, 1 and 0 of 5. The 4:10 plan also won 1 of 5 before the merge.

After Kaiya's playtest (2026-12-22) Rail Ghosts Easy and Normal got 45 s more before the first convoy and count a convoy as wrecked with one truck away. Over the same five seeds, east for the first convoy then west from 2:25 wins 5 of 5 (west only 3 of 5, west from 4:40 2 of 5, staying east too long 0 of 5); before, the best of five plans won 2 of 5. Hard is unchanged.

Played by hand on Normal after that change (2026-12-23, mouse and keyboard on a dev server at 9f4e4cae5, 36 to 59 fps, pause used to read the screen): holding the East cutting for the four east convoys **won at 9:07** (one move order, one attack click on a convoy 7 truck). A second game on the same plan, left to fight by itself from the first order to the eighth departure, **lost at 13:16 with 3 of 4**: convoy 7 got through, and the late push to the east yard did not reach it in time. The objectives panel kept an old count until the next comms line; fixed with this entry.

Pine Recon's Normal had one Thresher at every battery. It outranges the squad and shreds infantry, and the scripted squad never got past the third battery under any tactic tried. Taking it out of batteries B and C (4 Levies and 2 Breakers stay) gives a win with the whole squad alive. Easy and Hard are unchanged.

The Ford on Normal was not won in any of the attack plans tried, with the mission as it is or with Easy's relief force. The autopilot that builds the player's base puts buildings across its own Muster Point's door, and 60 to 105 soldiers stay sealed in: an infantry barracks has `factoryExitWidth` 0, so nothing keeps its exit clear (bug 44a6y). Selling the building in the way let soldiers out, and one such game took the Kiln command bunker, barracks and vehicle plant by 21:00, but its reinforcements arrived a few at a time and it had not finished by 30:00. The script result therefore says little about how hard the mission is for a person. Easy is won at 11:06 of the 25:00 the test allows.
