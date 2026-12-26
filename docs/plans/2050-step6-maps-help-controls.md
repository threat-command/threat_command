# 2050 review step 6: maps, first-run help, missing controls

Nov 11, 2026 · systems-architect-planner · for `main` at `b426a96e` · workstream #Threat_Command_Graphics

**solar.io's ask (2026-11-11).** Review step 6: "Maps, first-run help, missing controls". Plan first, then build. The target is skirmish against the AI in Chromium; "playable" means the dynamics work.

**Verdict: ready to implement.** The quick fixes, the keymap and the help content can start now. solar.io's answers are needed before three things: K2 (command-card keys), the core-map picks in M3b, and before M1 lands, because M1 breaks old saves (D9). Each task below merges on its own. Every task is 2050-only unless a decision says otherwise.

Marks: **[verified]** means checked in code, data or the live host this session. **[unverified]** is an estimate or an inference that the named task checks first.

## 1. What is true now (corrections to the review's step-6 list)

| Review finding | State on `b426a96e` |
|---|---|
| ~24 map props without art | **Closed.** Release `2026.11.11-6`, both local and on bespin (`/__gen/content/index.json`), has 35 `u2050.prop.*` entries: all 24 rule templates and 11 wrecks [verified]. The review read an older pack. All that is left is a visual check on each core map (M3b). |
| Arid biome unbuilt | This follows solar.io's decision MAP-Q2: temperate only for v1 (`docs/decisions.md`). It is a decision (D7), not a defect. |
| 1 of 12 core maps | True. `content/maps/core/s1-first-light` is a generator 1.0.0 map on the *fixture* palette with 10 objects and no props, and it is the only "core" entry in the 2050 setup [verified]. There is no `slate.json`, no `index.json` and no contact-sheet tool. |
| Generator flaws | Recorded in `TASKS.md` and `docs/components/map-generator.md`: lane ramps over 20% grade; rivers only as a ring, and none on S 2-player maps; one Wild 7p XL fuzz failure (`supply-near`); a symmetry residual up to 2.0% on 5–7p maps; a 40×40 supply dock where Zero Hour's is 100×124. |
| **New: generated-map saves are fragile** | A 2050 save stores the generator form and regenerates the map when loaded. A map whose `logicHash` changed is refused (`theme2050/shell.ts` ~370) [verified]. So **any generator change makes every player save on a generated map unloadable.** M0 must land before M1 or M2. |
| No tutorial or help | True. There is a one-line control summary in the old HUD (`ui/hud.ts:88`) and five load-screen tips (`theme2050/shell.ts` `TIPS`). |
| Missing controls | There is no order queue, patrol or scatter in the sim. `followPath` takes only a map path label, and `path/groupDest.ts` lists scatter and waypoints as not ported [verified]. Zero Hour has a 16-point waypoint queue (`AIUpdate.h:706`, `queueWaypoint`) and `groupScatter` (`AIGroup.cpp:1762`) [verified, `.ref`]. |
| Select-same-type | Partly done. A double-click selects the same type **on screen** (`input/selection.ts` `sameTypeOnScreen`). Selecting across the map is missing. |
| Minimap pings | "Under attack" pings already show (`minimapModel.ts` `addPing`), and the announcer has cooldowns (`audio/eva.ts`). Missing: jumping to the last one, and player-placed pings. |
| Hotkey remapping | Keys are an `if` chain in `app.ts` `key()` (~line 3283), shared by both games. Options has no key list. |
| **New: the 2050 command card has no hotkeys** | Zero Hour's buttons get their key from the `&` letter in their label. 0 of 361 2050 button labels have one (`u2050-rules/ui/strings/en.json`) [verified]. So nothing on the 2050 card can be built or trained from the keyboard. |
| Opening camera | It centres on player 1's start building (`sim/simHost.ts:374`) at the highest zoom that keeps it in bounds. If there is no focus it falls back to (0.4 w, 0.45 h) (`app.ts:1722`). The review saw this once; Q1 tries to reproduce it. |
| Blank load-game thumbnails | Test saves have `thumb: false` by design (`save/testSaves.ts:33`). Manual saves read the WebGL canvas outside a frame (`saveService.ts:151`) [cause unverified; on a canvas without `preserveDrawingBuffer` that reads blank]. |
| `?mapseed=` opens the old UI | `?mapseed`, `?mapcore` and the other direct-start parameters skip `startShell2050`, so the theme and the 2050 HUD are never mounted (`games/placeholder2050.ts` ~180, `theme2050/index.ts`) [verified]. |

## 2. Design rules for this step

- **2050-only by construction.** New keys and actions live in a per-game key table (K1). Zero Hour's table reproduces today's behaviour exactly, and a test proves it. Wherever a control would naturally fit Zero Hour too, D4 asks solar.io.
- **The sim stays hash-stable.** New sim state is written to the world hash and the checkpoint only while it is in use. This is the established pattern (`core/world.ts` hash, for example "written only while sabotaged"). So no existing Zero Hour or 2050 hash moves, and no test save needs re-recording for K4.
- **No rules edits**, except M4, which is batched with the other sessions' rules work. Command-card hotkeys are assigned in the client at runtime, so the step-4 faction redesign changes nothing here.
- **Help never hand-writes faction specifics.** Faction pages are generated from `docs/skins/2050/<faction>.json` and the strings pack. Mechanic pages pull their numbers from the shipped rules through tokens, and a test fails on a token that does not resolve. When step 4 rewrites rosters, the help follows without anyone editing it.
- **Prior art.** Zero Hour's own controls from EA source: waypoint mode, scatter, select matching units, view last radar event, the command-centre view, eight saved camera views (`MessageStream.h:162-252`). Genre conventions, from general knowledge and not re-checked this session: Shift-queued orders and P-patrol (StarCraft II); idle villager and military keys and Home (Age of Empires II); a hotkey screen with conflict detection (OpenRA).

## 3. Tasks

Size is in agent-days. **Sim/hash** says whether the task touches `packages/sim` and whether any hash moves. **Risk** sets the testing tier (`CLAUDE.md` "Testing effort follows risk").

### Quick fixes

| ID | Task | Main files | Acceptance (tester-checkable) | Size | Sim/hash | Seat | Risk |
|---|---|---|---|---|---|---|---|
| **Q1** | Opening camera: reproduce, then fix | `app.ts` (`beginGame`, ~1718), `sim/simHost.ts` (focus) | Three starts: a shell skirmish (Argent, M generated), a 4-player map from start 3, and a "Start in progress" test save. Each first frame shows the player's HQ in the middle third of the view (screenshots). If none fails, close it as not reproduced and attach the screenshots. | 0.5 | no | coder | ordinary |
| **Q2** | Direct-start URLs use the 2050 theme and HUD | `games/placeholder2050.ts`, `games/native2050.ts`, `ui/theme2050/index.ts` | `?game=2050&mapseed=7` and `&mapcore=s1-first-light` draw the themed bar with pictured buttons, matching a shell-started game in a side-by-side screenshot. `?rules=fixture` still starts the placeholder. | 0.5 | no | coder | ordinary |
| **Q3** | Save thumbnails | `save/saveService.ts`, `app.ts` (`sceneCanvas`), `theme2050/screens/saves.ts`, `save/testSaves.ts` | A manual save shows a thumbnail of the view when it was saved. Each of the 10 test saves shows its map's preview (`theme2050/mapPreview.ts`). The capture is 2050-only unless D4 says otherwise. | 0.5 | no | coder | ordinary |

### Controls

| ID | Task | Main files | Acceptance | Size | Sim/hash | Seat | Risk |
|---|---|---|---|---|---|---|---|
| **K1** | Keymap foundation: actions, per-game default tables, player overrides, reserved-key check. The key chain moves out of `app.ts`. | new `packages/client/src/input/keymap.ts` (pure), new `apps/game/src/input/keys.ts` (dispatch), `app.ts` (`key()` shrinks to a call), `settings.ts` (`gen.settings.keys.<game>`, migrates `wasdCamera`), `client/input/keyboard.ts` | A table test runs every key and modifier combination through the old chain and the new dispatch. Zero Hour and 2050 (WASD on and off) give identical actions. A binding to a browser-reserved combination is refused with the reason. The old `wasdCamera` setting carries over. | 2 | no | coder | ordinary |
| **K2** | 2050 command-card hotkeys | `client/ui/cameoBook.ts` or a new `client/ui/cardKeys.ts`, `ui/controlBar.ts`, the 2050 tooltip | The pick follows D3. Under the recommended option, a test over the shipped 2050 rules shows every enabled cell of every command set has a key that is unique within its set and not reserved by K1. The key is underlined and named in the tooltip. Selecting the Argent HQ and pressing the builder's key trains one. Zero Hour's `&` keys are unchanged. | 1 | no | coder | ordinary |
| **K3** | Selection and camera keys: same type across the map, idle builder/gatherer (cycles), idle army, last alert (cycles through the last 5), HQ, 4 camera bookmarks | `keys.ts`, `input/selection.ts`, `ui/minimap.ts` (alert history), `app.ts` view state (bookmarks join `saveView`), an idle bit in the **view** snapshot (`packages/sim/src/snapshot/encode.ts`, `sim/snapshotStore.ts`) | Each action has one walkthrough in a live game. Bookmarks survive a save and load. "Idle" is defined in a unit test with fixtures (no order, not gathering, not building). | 2 | view encoding only; world hash untouched | coder | ordinary |
| **K4** | Sim: order queue (move, attack-move, attack-object; at most 16, as in EA), `patrol` (an attack-move loop through at most 16 points), `scatter` (port of EA `groupScatter`). A non-queued order clears the queue, as EA's `doMoveTo` does. | `sim/src/contracts.ts` (`queue?: true` on those commands; `patrol`, `scatter`), `commands/handlers.ts`, the AI machine states, `persist/codec.ts`, `core/world.ts` hash (only while non-empty), new `packages/sim/scenarios/u2050/orders/*` | New scenarios: a queued move-move-attack arrives in order; patrol cycles and fights what it meets, then resumes; scatter spreads a clump; stop clears the queue. A save mid-queue loads and continues with equal hashes. **No existing hash moves:** the 185 Zero Hour scenarios, the 2050 suite and `npm run test-saves -- --check` all pass unchanged. | 3 | yes, additive; no hash moves | coder | **risky** (shared sim, determinism) |
| **K5** | Client wiring for K4: Shift+command-click queues, in both mouse models. The patrol key, then clicks (Shift adds points). The scatter key. A selected unit's queued path is drawn as a line with markers. | `client/input/orders.ts`, `client/input/mouse.ts`, `keys.ts`, the click-marker overlay | One walkthrough each: queue, patrol, scatter, and a queue cancelled by a plain order. Unit tests on `ordersFor` with `queue`. The Zero Hour key table does not carry these actions. | 2 | no | coder | ordinary |
| **K6** | Options → Keys screen: grouped actions, click to rebind, conflict prompt, reserved-key refusal, reset, and presets (WASD / Arrows, replacing the WASD switch) | `theme2050/screens/options.ts`, a new `theme2050/screens/keys.ts`, `shell.css` | A rebind takes effect in the next game and survives a reload. A conflict asks before it swaps. Reset restores the defaults. | 2 | no | **designer** | ordinary |
| **K7** | Colour-blind options as D5 scopes them. Recommended: a colour-vision-safe player palette and a "relation colours" mode (own, ally, enemy) for the minimap, selection rings and health bars. These remap what is *displayed*; the slot's colour index, the sim and saves are untouched. | `theme2050/screens/options.ts`, `ui/minimap.ts` / `minimapModel.ts`, the team-colour lookup in the render, `settings.ts` | A test computes the smallest pairwise ΔE2000 of the 8 player colours under simulated deuteranopia, protanopia and tritanopia; it must stay above a stated bar (the designer sets it; 10 is the starting proposal). One screenshot per mode in Chromium's "Emulate vision deficiencies". | 2.5 | no | **designer** | ordinary |

### First-run help

| ID | Task | Main files | Acceptance | Size | Sim/hash | Seat | Risk |
|---|---|---|---|---|---|---|---|
| **H1** | Help content and format: topics in Markdown with tokens (`{{rules:<path>}}` for numbers, `{{key:<action>}}` for bindings). Topics: basics, economy (including docks running dry), power and brown-out tiers, hacking, modes, ranks and powers, factions (generated), controls (generated from K1). The current load-screen `TIPS` move here. | new `content/help/u2050/*.md`, new `docs/formats/help.md`, a loader in `client/ui/helpModel.ts`, the faction page generator | A test fails when a token does not resolve against the shipped rules or keymap, or when a topic a tip links to is missing. A faction page changes when its `docs/skins/2050/<faction>.json` changes, with no help edit. | 1.5 | no | coder (words: drafts for solar.io; see D1) | ordinary |
| **H2** | Field Manual screen: from the main menu, from the Escape menu, and on F1 in game (pauses a skirmish). Topic list and page. The keys page reads the live bindings. | new `theme2050/screens/manual.ts`, `escapeModel.ts`, `mainMenu.ts`, `shell.css` | Each entry point opens it. F1 in game pauses and closing resumes. Every topic renders with tokens filled. Uses a stub keys page until K1 lands. | 2 | no | **designer** | ordinary |
| **H3** | First-time tips: one card per trigger, shown once per browser profile, each linking to its manual topic. An Options switch turns them off and "Reset tips" brings them back. Triggers: first game start; first brown-out (`brownoutTierChanged`); first incoming hack (`hackIncoming`); hack uplink bought; first rank (`rankChanged`); first power ready (`specialPowerReady`); a dock runs dry (the existing notice). The setup screen's mode picker shows each mode's description. | new `client/ui/tipsModel.ts` (pure: events in, card out), new `theme2050/tips.ts`, `theme2050/hud.ts`, `screens/setup.ts`, `settings.ts` | A unit test feeds event streams and asserts which card shows, and that it shows only once. In a live game a brown-out shows its card once and never again after a reload. The card is styled with H2's components. | 2 | no (reads events only) | coder | ordinary |

### Maps

| ID | Task | Main files | Acceptance | Size | Sim/hash | Seat | Risk |
|---|---|---|---|---|---|---|---|
| **M0** | A 2050 save keeps its map: a save on a generated or library map stores the map source, and loading uses it before regenerating. Saves made before M0 regenerate as today. | `theme2050/shell.ts` (`pendingStart`, `loadGame`), `client/save/format.ts`, `save/saveService.ts`, the existing share codec (`client/store/maps.ts`) for packing | With a generator stub that changes output, a save made before the change still loads and passes every hash checkpoint. Save size is reported (0.2–0.6 MB expected [unverified]). A save from before M0 behaves as today. | 1.5 | no | coder | **risky** (player data) |
| **M1** | Generator 1.7.0, part 1: lane ramps within a grade bar (a new analyser check `laneGrade`, bar set in biome data; proposal ≤15%, measured against what sim vehicles climb cleanly), the Wild 7p XL `supply-near` failure, and fuzz at 500 of 500 | `mapkit/src/generate/{height,lanes,resources,retry}.ts`, `mapkit/src/analyze/**`, `tests/generate/goldens.json`, `docs/components/map-generator.md` | `npm run map -- fuzz --count 500` passes 500. The `laneGrade` check fails on a 1.6.0 map known to be steep (mutation proof). Goldens re-recorded deliberately. `npm run test-saves` regenerated. `maps:ai` no worse than 1.6.0's 29 of 36. | 2 | no (map `logicHash`es move for new generations only) | coder | ordinary |
| **M2** | Generator 1.7.0, part 2 (same version as M1, so output moves once): a bank-to-bank river that obeys the symmetry group, and a river option on S 2-player maps | `mapkit/src/generate/river.ts`, `water`, the bridge placement | 50-map fuzz per water style with no hard error. Every lane crosses at a bridge or ford (existing test extended). One screenshot of each river shape. | 2.5 | no | coder | ordinary |
| **M3a** | Core-map candidates: `slate.json` (MAP-Q5: 4×2p S,S,M,M; 4×4p M,M,L,L; 2×6p L,XL; 2×8p XL), `map -- candidates` (20 seeds per slot, ranked by analyser score and variety), and an HTML contact sheet | `content/maps/core/slate.json`, `mapkit/cli/map.ts`, new `tools/maps/contact-sheet.ts` | The command writes 240 previews and their reports. The sheet opens in a browser and each slot shows its 20 candidates. | 1.5 | no | coder | ordinary |
| **M3b** | Freeze solar.io's picks: tune each against the plan's checklist (`maps-2050.md` 6.1), name them (`sam-naming`), write `index.json`, add `coreMaps.test.ts` (compile and identity, fairness, expected count), list them in setup with previews, and drop `s1-first-light` from the 2050 setup (it stays as a fixture). Lineage is recorded for information only: no byte-regeneration test, so old generator versions need not be frozen in code. | `content/maps/core/**`, `mapkit/tests/core/coreMaps.test.ts`, `apps/game/src/maps/client.ts` | Plan 6.3 gate rows 1–3 and the visual row: each map in Agent Brave shows art on every placed prop and no stand-in. solar.io has approved each name. | 3.5 | no | coder with solar.io | ordinary |
| **M3c** | AI soak of every core map (`npm run maps:ai`): a baseline now, re-run after step 5 lands | report under `docs/qa/` | Every map and pairing reaches each other's outer perimeter with no unit stuck (plan 4.6 criterion 5), or the failures are listed per map | 1.5 | no | coder | ordinary |
| **M4** | Supply dock nearer Zero Hour scale: the generator spaces docks by their footprint, and the 2050 dock footprint grows | `tools/content` footprints (the rules build), `mapkit/src/generate/resources.ts` | The dock's blocking footprint matches its art within 10%. Gatherers dock from every side in a scenario. 2050 scenario hashes and test saves are re-recorded in **the same batch as the other sessions' rules changes** (ask core). | 1.5 | **rules change: 2050 hashes move** | coder | ordinary |

**Not in this step:** the editor's remaining Gate E work (`.tcmap` sharing and the Firefox/Safari run); replay viewer and observer; formations; touch controls (iPad plan); destructible bridges; the symmetry residual, which plan text assigns to hand-tuning the 6p core maps in M3b.

## 4. Build order (most player-visible value first)

Two tracks run in parallel, because they touch different files. Inside each track, merge in order.

**Controls and help**
1. **Q2, Q1, Q3**: hours each; every player meets these in the first minute.
2. **K1**: the key dispatch leaves `app.ts`. Land it early, because `app.ts` is the file other sessions touch most.
3. **H1, then H2 (designer) and K2** in parallel: the manual and keyboard building close the review's biggest player gap.
4. **K3**: selection and camera keys.
5. **H3**: tips, once H2's components exist.
6. **K4, then K5**: the order queue, patrol and scatter. This is the only sim work in the step, so it gets the risky-tier proof.
7. **K6** (designer), then **K7** (designer).

**Maps**
1. **M0**: before any generator change.
2. **M3a**: candidates from 1.6.0 so solar.io can start judging layouts, and **M1 + M2** together as 1.7.0.
3. Regenerate the candidates on 1.7.0, then solar.io picks (D6), then **M3b**, then **M3c**.
4. **M4** whenever core or design next batches a rules change.

About 36 agent-days in all: controls 14.5, help 5.5, maps 14, quick fixes 1.5. solar.io's time for picks and names is extra.

## 5. Decisions for solar.io

**solar.io's answers (2026-11-11 16:48 CST): D1a D2a D3a D4a D5a D6a D7b D8a D9a.** Every recommendation was taken except D6: **all 12 core maps ship together** (D6a), not 6 first. So M3b freezes all 12 slots before the core maps go into setup, and arid (D7b) follows the full slate.

| # | Question | Options | Recommendation |
|---|---|---|---|
| **D1** | First-run help: what form? | (a) Field Manual and first-time tips; (b) a scripted tutorial mission; (c) both | **(a) now.** A tutorial scripted against today's rosters would need rewriting after step 4. Revisit (b) once step 4 settles. Agents draft the help wording; you approve it. |
| **D2** | Default keys for the new 2050 actions | Approve the proposal, or edit it | Proposal (2050 only): **H** jump to HQ · **Tab** last alert (cycles) · **,** idle builder (cycles) · **/** idle army · **Ctrl+double-click** same type across the map · **Shift+order** queue · **Shift+P** patrol (P stays Guard Area) · **Shift+X** scatter · **F1** Field Manual (the F1–F3 debug views move to dev builds only) · **Ctrl+F6..F9** save a camera view, **F6..F9** go to it. Every combination is checked against browser-reserved keys in K1 [unverified for Windows/Linux Chromium: Ctrl+digit and Alt+digit may switch tabs there, which would also affect today's control groups. Step 8 should test it, and fullscreen Keyboard Lock is the likely fix]. |
| **D3** | 2050 command-card hotkeys | (a) A letter from each button's name, assigned automatically and skipping the camera and command keys; (b) a positional grid (Q W E R / A S D F / Z X C V, which clashes with the WASD camera); (c) none | **(a).** It survives roster changes, keeps your WASD camera, and is how Zero Hour players expect it to feel. (b) could later be a preset in K6. |
| **D4** | Zero Hour: which of these controls, if any, should Zero Hour get too? | (a) None now; (b) only Zero Hour's own: waypoint mode, scatter, select matching, last radar event, saved camera views, the command-centre key, under EA's keys; (c) everything, including remapping, the thumbnails fix and colour-blind options | **(a) now.** Build K1 so that (b) is just a table change, and take (b) as one Zero Hour fidelity task bundled with the open "classic keys" decision. |
| **D5** | Colour-blind scope | (a) A safe player palette plus relation colours; (b) (a) plus shape cues on the minimap and patterned health bars; (c) palette only | **(a).** (b) can follow if playtests ask. |
| **D6** | Core maps: how many before the first release? | (a) All 12 of MAP-Q5 together; (b) 6 first (2p S and M, 4p M and L, 6p L, 8p XL), then the other 6 | **(b).** Curated maps reach players sooner. You pick each from the contact sheet and approve each name. The other 6 follow the same path. |
| **D7** | Arid biome (MAP-Q2 said temperate only for v1) | (a) Keep temperate only; (b) add arid after the first 6 core maps (about 3–4 days: CC0 tiles, biome rules, prop classes) | **(b).** It adds variety but does not change how the game plays, so it comes after the slate. |
| **D8** | Player-placed minimap pings (named in the review) | (a) Drop them for single-player; (b) build them now | **(a).** A ping has no reader without allies or multiplayer. "Jump to last alert" covers the useful half. This narrows the review's list, so it is yours to approve. |
| **D9** | Saves on generated maps made **before M0** stop loading once 1.7.0 lands | (a) Accept it: they show the existing "map is not the same any more" message; (b) keep generator 1.6.0 frozen in code so they still load | **(a)**, unless you have saves you want to keep. If you do, (b) costs about half a day plus a frozen copy of the generator. |

## 6. Risks

| Risk | Response |
|---|---|
| K4 changes the sim that Zero Hour shares | Additive commands, state hashed only while non-empty, and the full Zero Hour suite plus `test-saves -- --check` must pass unchanged. Risky-tier proof: break the "only while non-empty" guard and watch a named Zero Hour scenario fail. |
| Merge conflicts in `app.ts` with core and the AI session | K1 lands first and moves the key handling into its own module. Later tasks touch `keys.ts`. |
| Step 4 rewrites rosters, command sets and mechanics | Card keys are assigned at runtime (K2), faction help is generated (H1), and patrol and scatter are keys, not command-set buttons. Design can add buttons when it rebuilds command sets; tell #Threat_Command_Design. |
| A generator change breaks saves and test saves | M0 first. M1 and M2 ship as one version. `npm run test-saves` is regenerated in the same merge. |
| Browser-reserved keys on Windows and Linux | K1's reserved list and refusal. Step 8 (release session) confirms it on real machines; the fix there is fullscreen Keyboard Lock. |
| Core-map AI soak results change after step 5 | M3c is a baseline and is re-run after step 5. Maps are frozen source, so roster changes do not move them. |
| Help drifts from the rules | Tokens resolve against the shipped rules in a test, so a rules change that removes a number fails the build rather than leaving wrong text. |
