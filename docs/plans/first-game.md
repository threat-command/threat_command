# A guided first game (D1)

Dec 17, 2026 · plan item D1 of `docs/plans/2050-go-forward.md`

solar.io: "A guided first game". **Done when:** a new player finishes the guided first game without the manual.

**Summary.** The guided game is an ordinary 2050 skirmish started from a fixed setup, with a coach layer in the client on top. It is a 1v1 as Argent against an Easiest AI with a 10-minute no-rush, on the small core map First Light. The coach reads game state each frame and shows one step at a time. It marks the control-bar button or the spot on the map that the step needs, and it finishes when the player wins. The sim does not change, so no hash, scenario, test save or replay moves.

## 1. Player flow

**How a player gets there**
- **The main menu** gets a new entry, **First game**, directly after Skirmish. Its line reads: "A guided game against a gentle AI: build, gather, train and win, one step at a time." It is always shown, so the guided game can be replayed.
- **A one-time offer on first run.** A small card appears over the main menu: "New to Threat Command? Play a guided first game (about 15 minutes)." Its buttons are **Play the guided game** and **Not now**.
  - It shows after the terms dialog is accepted, or on the first menu show if the terms were accepted earlier.
  - It shows only when the offer was never answered, the guided game was never finished, and no setup has been played before (`gen.2050.setup.last` is absent).
  - It never shows on a direct start or a page with `qa=`, the same rule as `termsDue` in `screens/terms.ts`.
  - Either button records that the offer was answered.
- **Starting the game.** Both entries call `Shell2050.start(firstGameSetup(), null)` with a guided flag. The game goes straight to the load screen with no setup screen. The guided setup is never written as "last setup".

**Steps.** A step's condition is latched: once true, it stays done. Steps are checked in order, and the active step is the first one not yet done. Out-of-order play therefore just skips ahead (for example, a player who builds the Muster Point early).

When a step needs a selection the player does not have (for example, a build button when the Mason is not selected), the panel shows a "Select your Mason first" sub-line and rings that object on the map instead of marking a button.

| # | id | Prompt (title, then the gist of the text) | Done when | Marks |
|---|---|---|---|---|
| 1 | `welcome` | "Your first game". You are Argent, with a headquarters (Command Hub) and a builder (Mason). Move the camera with the camera keys or the screen edge. | The player clicks **Start** on the card | none |
| 2 | `select` | "Select your builder". Left-click the Mason. | The selection holds a live, owned `u2050.Mason` | Ring on the Mason |
| 3 | `power` | "Build power". Click Fusion Plant, then click open ground near your Hub. | An owned `u2050.FusionPlant` is complete (`construction === -1`) | `u2050.Cmd_BuildFusionPlant` |
| 4 | `depot` | "Build a Depot by a supply dock". Supplies come from docks. A Depot is where your Ferry delivers them, and it comes with a free Ferry. | An owned `u2050.Depot` is complete | `u2050.Cmd_BuildDepot`, plus a ring on the owned-side supply dock nearest the Hub |
| 5 | `harvest` | "Money comes in". Your Ferry flies boxes from the dock to the Depot. Watch Cash go up. | A `supplyDelivered` event to an owned center | Ring on the Ferry; the Cash readout (`#sh-readouts .sh-ro--cash`) is marked |
| 6 | `barracks` | "Build a Muster Point". This trains infantry. | An owned `u2050.MusterPoint` is complete | `u2050.Cmd_BuildMusterPoint` |
| 7 | `train` | "Train an army". Select the Muster Point and train 8 soldiers. Wardens beat infantry and Lancers beat vehicles. | Owned live Wardens + Lancers reach 8 | `u2050.Cmd_TrainWarden`, `u2050.Cmd_TrainLancer` (or a ring on the Muster Point) |
| 8 | `attack` | "Attack". Drag a box around your soldiers, press {{key:order.attackMove}} and click the enemy base (ringed, also on the radar). | An `objectDied` whose victim belongs to the enemy and whose killer belongs to player 1 | Ring on the nearest surviving enemy building that counts for victory (`mpCountForVictory` structure or caravan), nearest the army; the enemy start until one is seen |
| 9 | `win` | "Win". Destroy every enemy building that counts for victory. Train more soldiers if you need them. | `UiFrameState.outcome === 'victory'` | Ring on the nearest surviving counting enemy building, moving as they die |

The panel's header reads "Step n of 9". Each card has a **Field Manual** link to its topic (`basics`, `economy`, `power`, `factions/argent`), the same link the tip cards use.

**End.**
- **Victory** opens the normal score screen, with one extra line: "First game complete. Skirmish is next: pick your own map, faction and opponents." The shell records `done` in the guided-game setting.
- **Defeat** opens the normal score screen with the line "Your base fell. Play again to restart the guided game." **Play again** relaunches the guided game with the coach (`last` carries the guided flag).

**Skip and quit**
- The panel has **Hide** (collapse it to a "Step n of 9" pill; clicking the pill opens it again) and **End guidance** (the coach turns off and the game continues as a plain skirmish).
- Quitting from the Escape menu ends the guided game as it ends any game. Progress is not kept; the menu entry starts a new guided game.
- While a guided game runs, the first-time tip cards are held back: `Tips` deps `inGame()` returns false. The tips are therefore not marked as seen and show in the player's first plain skirmish.

## 2. The match

| Choice | Value | Why |
|---|---|---|
| Map | Core map `s1-first-light` ("First Light"): S size, 2 starts, 10 supply docks, no map structures, water or roads | `docs/plans/2050-objectives-build.md` answer 4 already reserves it for this game with no structures. A neutral drone tower attacks everyone (solar.io 2026-12-12), which is wrong for a first game. `resolveMap` re-palettes it to 2050. |
| You | Slot 1, Argent, Standard general, start 1, a fixed colour | Argent's Depot comes with a free Ferry that harvests by itself (`spawn`, `initialBurst: 1`), so harvesting needs no extra lesson. The Field Manual already calls Standard "the best choice for a first game". |
| Opponent | Slot 2, **Easiest AI**, Argent, `generals[1] = 'standard'`, start 2 | A mirror match: the base you attack looks like yours. Setting Standard explicitly avoids a Random general draw. |
| Gentleness | Easiest (existing): you get x3 income, half build time, take 25% damage, deal x2 damage, x2 range and x2 sight against it, and its attack teams are 70% size. Plus `noRush: 10` (existing, the maximum choice) and `superweapons: 'none'` | Everything already exists, so nothing is added to the AI or the sim |
| Money | $15,000 (`DEFAULT_CASH_2050`) | A forgiving start; income still matters for the army |

- **Code.** `firstGameSetup()` in `apps/game/src/ui/theme2050/firstGame/setup.ts` builds the `Setup2050` with `newSetup` and the existing `with*` helpers. Every slot field is fixed, so `slotsForGame` takes nothing from `random` that changes the result.
- **Determinism.** The guided game is a normal `'2050.skirmish'` start, with seed 61 as for every setup-screen game.
  - Save, load and replay work unchanged.
  - A loaded save of a guided game is a plain skirmish with no coach (open question 6).
  - The coach issues no commands, so recordings are ordinary.
  - No scenario hash, `u2050` scenario, test save or Zero Hour hash moves. Keep `packages/sim` untouched. If a change seems to need the sim, stop and come back to this plan.

## 3. Integration points

All new code lives in `apps/game/src/ui/theme2050/firstGame/`.

- **`model.ts`** (pure: no DOM and no sim import beyond types).
  - `FIRST_GAME_STEPS` holds each step's id, card id `first.<id>`, `done(facts)`, its marks, and an optional `needs` (the template that must be selected).
  - `class FirstGameRun` has `update(facts) → { active, doneIds, finished }`, latched.
  - Template and command ids are listed once here.
- **`facts.ts`** (pure). `factsOf(input) → CoachFacts`, where the input is:
  - `cur: ReadonlyMap<number, Pose>` (`app.client.store.cur`, where `Pose` comes from `apps/game/src/sim/snapshotStore.ts` and carries `template`, `owner`, `construction`, `dead`);
  - `selected: ReadonlySet<number>`, `player`, `tick` and `outcome` from `UiFrameState` (`apps/game/src/ui/host.ts`);
  - the `SimEvent`s since the last call (`supplyDelivered`, `objectDied`, `unitProduced`);
  - `local = 1`;
  - the start positions of `last.map`.

  Events accumulate into latched counters. The live client and the headless test both feed this same function.
- **Per-frame feed.**
  - Add an optional `frame?(state)` hook to `HudHooks` and call it from `Hud2050View.frame` (`theme2050/hud.ts`). The shell forwards it to the coach while the game is guided.
  - Events come from `app.eventTap`, which the shell sets in its constructor (`shell.ts`, for `tips.onEvent`). Wrap it so that it feeds both.
- **Starting the game.**
  - `MainMenuActions.firstGame` (`screens/mainMenu.ts`) leads to `Shell2050.startGuided()`. That sets `this.guided`, calls `start(firstGameSetup(), null)`, then mounts the coach after `launch` reaches `state = 'game'`.
  - `toMenu`, `exitToMenu` and `showScore` tear it down.
  - The offer card uses the same pattern as `TermsScreen`: shown from `mount()` after the terms check.
  - The setting is `gen.2050.firstgame` = `{ v: 1, offered, done }` in `apps/game/src/settings.ts`, with guarded load and save like `loadTermsAccepted`.
- **The coach panel** (`firstGame/coach.ts`).
  - Its element goes in the shell root, in the tips layer's place (`.sh-tips` sits top-left under the HUD pill, `shell.css` around line 705). Tips are held back during a guided game, so the two never overlap.
  - Build each card with `helpCard` (`helpView.ts`) from `HelpBook.card('first.<id>')`.
  - The words live in a new `content/help/u2050/first-game.md` with `kind: cards`. It uses the same format as `cards.md` (`## first.select`, then `kicker:`/`title:`/`topic:` lines and the text) and gets `{{key:…}}` filling and link checks for free. The `import.meta.glob` in `help/helpBook.ts` picks it up.
- **Marking a control-bar button.**
  - Add `ControlBar.coach: ReadonlySet<string>` (command ids, `apps/game/src/ui/controlBar.ts`), applied inside `button()` as class `cb-btn--coach`.
  - The grid is rebuilt on every `setUi`, so a class added from outside would be lost. The setter also re-marks the live grid (`[data-command]`).
- **Marking a spot on the map.**
  - Add `ShellHost.setCoachMarks?(marks: { x: number; y: number; radius: number }[])`. The App draws them like the guard rings: `ringPoints`, then `projectToScreen` (app.ts around line 2553) into a `ZoneRings`-style SVG (`ui/zoneRings.ts`), with a new kind `coach`, each frame.
  - Marks also go to the minimap if that is cheap; otherwise skip it.
  - The ring's screen position is also what the scripted QA run clicks.
- **Completion markers** (DOM, so they also work in a production build).
  - `document.documentElement.dataset.firstGame` is `step:<id>`, `done`, `lost` or `ended`.
  - The coach element carries `data-steps-done="<n>"` and `data-step="<id>"`.
- **Scenario scripting** (`packages/sim/src/scenario/run.ts`, `packages/sim/scenarios`). This is not reused. Scenarios are sim conformance files (a world, commands and expectations) with no client selection, coach or skirmish shell. The headless test instead reuses the test-save maker's path (`scripts/testSaves/lib.ts`: `SimHost`, `rulesSkirmishOf`, a committed core map compiled by `@threat-command/mapkit`). That is the page's own start path, run in Node.

## 4. Tests

The tier is **Ordinary** (client only, no sim). Two surfaces carry the risk, so test them harder:
- `Shell2050.launch` and `start`, which every 2050 skirmish shares;
- `ControlBar.button()`, which draws every game's bar.

**Unit tests** (`apps/game/tests/theme2050/firstGame.test.ts`). Write them first and show them red, then green.
- **Model.** Each step completes on its hand-built `CoachFacts`, and not on the facts of the step before. Latching holds: losing the Fusion Plant does not reopen `power`. Out-of-order play skips ahead. `needs` shows the "select first" state. `finished` is true only on victory.
- **Facts.** Synthetic `Pose` maps and event lists give the expected counters, including cases that must not count:
  - an enemy's Depot;
  - a Depot still under construction (`construction` 40);
  - an `objectDied` whose killer belongs to the enemy.
- **Setup.**
  - `firstGameSetup()` names `core:s1-first-light`, Easiest, `noRush: 10`, superweapons none, and Standard for both slots.
  - `slotsForGame` gives equal slots for two different `random` functions.
  - `setupProblems` is empty.
- **Offer.** `firstGameOfferDue` is false with `qa=`, false on a direct start, false once answered, and false with a remembered setup.

**Headless run** (`apps/game/tests/theme2050/firstGame.headless.test.ts`, added to `tests/slow-tests.txt`).
- Start `firstGameSetup()` through `SimHost` with `autopilot: 'easy', autopilotHuman: true` on slot 1, the same flags `?autopilot=easy&autopilotHuman=1` uses, so the slot keeps its Easiest assist.
- Pump ticks, feed posted snapshots into a `SnapshotStore` and events into `factsOf`.
- The test driver plays the UI-only steps (`welcome`, and the `select` steps, by handing the ids of the right template as the selection).
- Assert that steps 1 to 8 complete in order within 25 game-minutes. Log the victory tick if one comes, but do not gate on it; the browser run gates the win.
- This proves the conditions read real game state, not just the shapes the unit tests built.

**Tooltips** (`apps/game/tests/theme2050/tooltips.test.ts`, solar.io 2026-11-13). Add these, each with a `title`:
- the coach panel (Start, Hide, the pill, End guidance, Field Manual);
- the offer card (Play the guided game, Not now);
- the new menu entry (its `line` is its title).

`window.__tips.missing()` must stay empty during the browser run.

**Browser run** (Agent Brave, by the tester).
- **Setup.** Use a QA dev server on port 7120–7139 (`GEN_GAME_MODE=dev` or `npm run dev:game`), at `/?game=2050&qa=<tester>`. The run clicks the **First game** menu entry, because `qa=` suppresses the offer.
- **Driving.** Real clicks drive every step:
  - the marked `.cb-btn--coach` buttons;
  - canvas clicks at the coach ring's screen position to select and to place;
  - a box drag, the attack-move key and a click on the enemy ring.
- **Pass.** The run ends on `html[data-first-game="done"]`, `data-steps-done="9"` and the score screen with `data-outcome` victory.
- **Evidence.** Log the wall time and step count to `logs/verification.log`.
- **QA hooks the run may use** (dev build only; a human never needs any of them):
  - `__game.objects()` and `players()` for reading;
  - `__game.app.client.setSpeed(n)` to shorten waits;
  - `debug.giveMoney` only if money stalls the run, and then it must be logged.
- **Hooks the run must not use:** `?autopilot=`, `debug.damage`, `debug.kill`, `selectIds()`, or orders sent through `debugCommand`. Each would skip the very thing the step teaches.
- **One more check.** Open the dev build without `qa=` on a fresh origin and confirm the offer appears once after the terms dialog.

**Hashes.** With the sim untouched, `npm run test-saves -- --check` and the u2050 scenarios must not move. The tester runs `--check` once as evidence.

## 5. Track split

| Slice | Who | Depends on | Lands alone? |
|---|---|---|---|
| A. `setup.ts`, `model.ts`, `facts.ts`, `first-game.md` words (from the table above), the unit tests and the headless test | coder | none | Yes. Nothing is visible yet. |
| B. Wiring: the menu entry, the offer and its setting, the shell's guided lifecycle, holding back tips, `ControlBar.coach`, `setCoachMarks`, the score-screen line, the `data-first-game` markers, and a plain coach panel built from `helpCard` | coder | A | Yes. Playable with the default look. |
| C. Look: the panel's step header and pill, the button highlight (a pulse that stops under `prefers-reduced-motion`), the ring style, the offer card, the score line | designer | B's `CoachView` interface (`show(step)`, `collapse()`, `hide()`) can be stubbed, so C can start alongside B | Merges after B |
| D. The browser run and the hash check | quality-assurance-tester | B (C for the final run) | |

No review page for solar.io is needed. The panel reuses the tip card the game already ships, and the highlight is a small variation of the existing `lit` button state, so there is no real look choice to make.

## 6. Open questions (our defaults; none needs solar.io unless he disagrees)

1. **Faction.** Default: Argent. The alternative, Kiln, uses trucks, which read more plainly than flying Ferries, but Argent's harvest is automatic.
2. **Map.** Default: `s1-first-light`. It is small and empty but plain-looking (a generator fixture with a generic biome). The fallback is Hollow Pines, a hero map whose neutral drone towers attack everyone.
3. **Opponent faction.** Default: Argent, a mirror match. Its base looks like the player's own.
4. **Army size for `train`.** Now 8. At 5 a real-click QA run lost 2 and stalled at the Hub. A larger number makes the step drag.
5. **Menu position.** Default: directly after Skirmish. This moves the number keys of the later entries by one. The alternative is just above Field Manual.
6. **A loaded save of a guided game.** Default: it plays as a plain skirmish with no coach. Resuming the coach would need a `guided` field in the save's `start`, which is a format change for little gain.
7. **Moving the camera.** Default: no step of its own. The welcome text names the keys, and the attack step points at the radar. Add a step only if the browser run or a human playtest shows players get lost.
8. **Human proof.** The scripted run proves the guided game can be finished. "A new player finishes it without the manual" is best proven by one real first-time player. Default: note it as the remaining check when the work ships.
