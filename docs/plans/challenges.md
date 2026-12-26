# Challenge scenarios (D8)

Dec 17, 2026 · plan item D8 of `docs/plans/2050-go-forward.md` (Phase 3, "reasons to come back")

solar.io: "Challenge scenarios", decision "Do it". He said nothing more about their shape, so every choice below is a default he can override (section 7).

**Summary.** A challenge is an ordinary 2050 skirmish with a fixed setup and a goal. A small panel judges the goal each frame from what the client already sees, and the result is a bronze, silver or gold medal, kept in the browser. There are eight challenges, two per faction, all open from the start. The design reuses the guided first game's patterns (D1, `docs/plans/first-game.md`): the fixed-setup start, the per-frame feed, the panel and the score-screen line. **`packages/sim` does not change**, so no hash, scenario, test save or replay moves, and no balance run is needed. Ready to build.

**Originality.** This is not Zero Hour's Generals Challenge. There is no ladder of enemy commanders and no portraits or taunts. Each entry is a goal on one of our own core maps, with our own factions and AI levels.

## 1. What the player sees

- **Main menu.** A new **Challenges** entry sits after First game. Its line: "Eight set battles with a goal. Earn bronze, silver or gold."
- **Challenges screen.** One card per challenge, in the order of the table below. Each card shows:
  - the name, faction badge, difficulty pips (1 to 3) and one-line brief;
  - a setup line (map, opponents and difficulty, money, rules);
  - the goal and its three tiers;
  - the best medal earned, or "Not tried";
  - a **Play** button.

  The header shows the medal count ("Gold 2 · Silver 3 · Bronze 1 of 8"). While the guided game is not done (`gen.2050.firstgame.done`), the screen also says: "New to the game? Play First game first." **Back** returns to the menu.
- **Play** goes straight to the load screen, with no setup screen, the same way First game does. The setup is never written as the last setup.
- **In a game.** A panel at the top left (where the coach sits) shows:
  - the goal line;
  - the game clock against the next limit ("Gold if you win by 11:00 · 3:12 left");
  - the counter the goal is judged by ("Units lost 4 · gold at 6 or fewer");
  - the medal still within reach.

  **Hide** folds the panel to a pill. **End challenge** stops judging, and the game goes on as a plain skirmish.
- **Results.**
  - A goal that ends with the match (win goals) puts a line on the score screen. Example: "Challenge Clean Sweep: Silver (14 units lost). Best: Gold."
  - A goal that can be met mid-match (survive, kill the HQ, hold) shows a result card in the panel with **Keep playing**, **Restart** and **Challenges**. The medal is saved when it is earned.
  - Play again and Restart keep the challenge running, as `last.guided` does for First game.

## 2. The challenges

**Fixed for every challenge:**
- Seed 61, as for any setup-screen game.
- Every slot's start, colour, team, mode and general are pinned. The general is `standard` for factions without generals today, so `slotsForGame` draws nothing at random. This also holds when Kiln, Fray and Null Directive get generals: a pinned `standard` never turns into a Random draw.
- "Opponents" are AI slots. "Allied" means the same team, and "FFA" means no teams.
- A tier is met when the base goal and that tier's line are both true. **Bronze is always the base goal.**
- The thresholds are starting values (section 7, question 2).

| # | id · name | Brief | Setup | Goal and how it is judged | Bronze / Silver / Gold | Pips |
|---|---|---|---|---|---|---|
| 1 | `argent-clean-sweep` · **Clean Sweep** | Argent wins by trading well. Prove it. | Argent Standard, **Calder Ford**, start 1. Easy Kiln Ironclad, start 2. $15,000, no rush 5 min, superweapons none | Win. Medal by **units you trained that died** (`unitProduced` ids that later appear as `objectDied` victims, so drones and free Ferries don't count) | win / ≤ 15 lost / ≤ 6 lost | 1 |
| 2 | `argent-overwatch` · **Overwatch** | Two armies, one fortress, no way out. Hold until relief comes. | Argent **Hardlight**, **Redcut Quarry**, start 1. Hard Kiln The Host and Hard Null Directive (Aggressive), allied, starts 2 and 3. $30,000, no rush 3 min, superweapons one | Survive: not defeated at the time. Each tier is earned when the clock passes it. The result is final at gold or on defeat | 10:00 / 14:00 / 18:00 | 3 |
| 3 | `kiln-iron-tide` · **Iron Tide** | Small purse, small map, one way through. | Kiln The Host, **First Light**, start 1. Medium Argent Standard, start 2. **$7,500**, no rush off, superweapons none | Win by a time. Fails once the bronze limit passes | by 20:00 / 15:00 / 11:00 | 2 |
| 4 | `kiln-three-fronts` · **Three Fronts** | Everyone wants your foundries. Keep them standing. | Kiln Ironclad, **Saltreach**, start 1. FFA against Medium Argent Skyward, Medium Fray Ghost Cell and Medium Null Directive (Aggressive). $15,000, no rush 5 min, superweapons one | Win. Medal by **your structures destroyed** (victims of your own whose template the rules mark as a structure) | win / ≤ 8 lost / ≤ 3 lost | 3 |
| 5 | `fray-headhunter` · **Headhunter** | Find their Core and cut it out. Nothing else matters. | Fray Wreckers, **Hollow Pines**, start 1. Medium Null Directive (Defensive), start 2. $15,000, no rush off, superweapons none | Destroy the enemy HQ by a time (the first `objectDied` of an enemy object whose template has kind `commandCenter`). Final at the kill. Fails once the bronze limit passes | by 18:00 / 13:00 / 9:00 | 2 |
| 6 | `fray-five-finger` · **Five-Finger Discount** | Why build a tank when Kiln builds them for you? | Fray Ghost Cell, **Marrowdyke**, start 1. Medium Kiln The Host, at the start opposite. $15,000, no rush 5 min, superweapons none | Win. Medal by **enemy machines taken for good**: `ownerChanged` to you from an enemy, for any reason except `override`, `revert` and `debug`, and not a capturable structure | win / ≥ 3 taken / ≥ 8 taken | 2 |
| 7 | `null-grid-discipline` · **Grid Discipline** | Build faster than anyone, and never let the lights flicker. | Null Directive Aggressive, **Hollowmere**, start 1. Medium Kiln Ironclad, at the start opposite. $15,000, no rush 3 min, superweapons none | Win. Medal by **time spent in brown-out**: ticks when your `brownoutTierChanged` / `powerChanged` tier is ≥ 1 | win / ≤ 60 s / 0 s | 2 |
| 8 | `null-consensus` · **Consensus** | Every tower, every cannon, every factory. All of them. | Null Directive Defensive, **Ashgrove Interchange**, start 1. FFA against Medium Fray Wreckers and Medium Argent Standard; the fourth start is closed. $15,000, no rush 3 min, superweapons none | Hold every capturable structure on the map (templates with the `objective` component: 8 on Ashgrove) at once for 3:00 without a break. Medal by the game time the hold completes. Fails on defeat or once the bronze limit passes | by 30:00 / 22:00 / 16:00 | 3 |

Each faction plays twice and is fought at least twice. Each challenge uses a different map, and there are six kinds of goal. Medium is the setup screen's "Medium AI" (`normal`).

## 3. Judging, persistence and unlocks

**Facts** (pure, `challenges/facts.ts`).
- `ChallengeTracker.facts(input)` takes the same input as D1's `FactsTracker`: `cur`/`prev` from `app.client.store`, the events since the last read, `outcome`, `tick` and `local = 1`. It also takes three template sets from the rules, read where the shell already reads `victoryTemplates` (`shell.ts` around line 254): `structure`, `commandCenter` and objective templates.
- Import `PoseLike` from `firstGame/facts.ts`. Don't subclass the D1 tracker: its counters are specific to the first game.
- **Owners come from events first.** The tracker keeps `id → {template, owner}` from `objectCreated`, `ownerChanged` and `objectReplaced`, and falls back to `cur`/`prev`. The snapshot is filtered by fog, so an enemy HQ that dies out of sight may be missing from it.
- Own objects are always in the snapshot, so "objectives held" is the count of your live objects with an objective template. The total comes from the compiled map's object list.
- Counters (latched): trained units lost, structures lost, machines taken, brown-out ticks, enemy HQ killed at (tick), hold started at (tick) and hold completed at (tick).

**Judge** (pure, `challenges/judge.ts`). `judge(def, facts) → { earned: Medal | null, failed, final, reachable, metric }`.
- Earned is latched and only goes up.
- Goal kinds: `winMetric` (≤ or ≥ thresholds), `winBy`, `survive`, `killHq` and `hold`. Each has a short table of when it is final and when it fails.
- Time is game time (`tick / TICKS_PER_SECOND`), so pause and game speed do not change a result.
- `ChallengeJudge` (same file) wraps `judge` for the driver: it keeps the earned medal latched, and returns the first final verdict from then on.
- Edge rules as built: a win counts as having survived (Overwatch, gold); a win before the hold completes, or a defeat, fails the hold; a kill or a completed hold is judged by its own tick, so a late frame does not cost a tier; a win goal's counters freeze at the tick the outcome is first seen.
- The tracker also remembers every object a snapshot has shown (owner and template), because the map's own objects have no `objectCreated` and the client is not told of the death of an object it cannot see.
- The card text parts (`Brief:`, `Setup:`, `Goal:`, `Bronze:`, `Silver:`, `Gold:`) are read by `challenges/words.ts`.

**Storage.** `gen.2050.challenges` = `{ v: 1, best: { [id]: { medal, metric, tick, at } } }`. It is read and written in `apps/game/src/settings.ts` with guarded `loadChallenges` / `saveChallenges`, like `loadFirstGame`.
- The decoder is pure, in `challenges/store.ts`. It drops bad JSON, unknown ids, unknown medals and the wrong `v`.
- `mergeBest(old, result)` keeps the higher medal, or on a tie the better metric. A worse run never overwrites a better one.
- Medals are saved when earned, so quitting after a silver on Overwatch keeps the silver.
- A challenge whose setup changes in a material way gets a new id. Stored medals are never recomputed.

**Unlocks: all open.** Each challenge is pinned to one faction. A sequential ladder would make a Kiln player clear Argent first, which pushes people away instead of bringing them back. The pips and the order give the gentle path, and medals give the reason to return. A lock can be added later without a storage change.

**D10 (profile and medals) seam. D10 itself is not built here.**
- `challenges/store.ts` exports `challengeTotals(best) → { gold, silver, bronze, tried, total }`. The profile screen (`track/profile-history`, `screens/profile.ts`) can show one row from it by calling `loadChallenges()`.
- A challenge game is a normal skirmish. D9 records it as a replay and D10 counts it in history. A `challenge` tag on the replay entry would be a change to the D9 index format. That choice belongs to D10, and it is not taken here.

**Saves and replays.** A loaded save or a replay of a challenge plays as a plain skirmish with no judge, the same as D1. This stops save-and-retry for medals and needs no change to the save format.

## 4. Integration

All new code goes in `apps/game/src/ui/theme2050/challenges/` unless named otherwise.

| What | Where |
|---|---|
| The eight definitions and `challengeSetup(def): Setup2050` | `challenges/defs.ts`. Built like `firstGameSetup()`: `newSetup`, `withSlot`, `withTeam`, `withCash`, `withNoRush` and `withSuperweapons`, then `modes` and `generals` set for **every** slot |
| Words: brief, goal line and tier lines | `content/help/u2050/challenges.md`, `kind: cards`, one `## challenge.<id>` per challenge, as in `first-game.md`. It gets `{{rules:…}}` filling and link checks for free |
| Facts, judge and store (pure) | `challenges/facts.ts`, `judge.ts`, `store.ts` |
| Driver | `challenges/run.ts`, `ChallengeRun`, shaped like `FirstGameGuide`: `frame`, `event`, `finish(outcome)`, `endChallenge`, `dispose`, `result`. It issues no commands. The panel sits behind a `ChallengeView` interface (`show(verdict)`, `collapse()`, `result(card)`, `hide()`) so the designer can restyle it |
| Panel | `challenges/panel.ts`, in the shell root in the coach's place. Tips are held back while a challenge is judged (`Tips` `inGame()`), as in the guided game |
| List screen | `screens/challenges.ts` (new), opened by `MainMenuActions.challenges` in `screens/mainMenu.ts` |
| Starting a challenge | `shell.ts`. Replace `guidedNext: boolean` and `last.guided` with one `nextRun: RunKind \| null` and `last.run?: RunKind`, where `RunKind = { kind: 'guided' } \| { kind: 'challenge'; id }`. `startChallenge(id)` follows `startGuided`. `launch` takes `nextRun` under the same rule (never for a load, a replay or `again`) and calls `mountChallenge` beside `mountGuide`. `endGuide`'s teardown covers both |
| Per-frame and events | The existing `HudHooks.frame` forward (`shell.ts` line 269) and `app.eventTap` (line 80) also feed `this.challenge` |
| Score screen | `showScore` passes `guidedScoreLine(outcome) ?? challengeScoreLine(outcome)` as the note `ScoreScreen.show` already takes. Rename the note's `data-first-game` attribute to `data-note` |
| QA markers | `html[data-challenge]` = `run:<id>`, `medal:<tier>`, `failed` or `ended`. The panel carries `data-medal` and `data-metric` |

**What would need the sim, and is left out.**
- **Ending the match on a mid-match goal.** This is D5's Decapitation and Domination (`track/win`, `docs/plans/ways-to-win.md`). It is not a new rule.
- **Restriction challenges** (for example "no aircraft"). These would need a build ban for each player in `SimConfig`, which would re-record the u2050 hashes and need a balance run. Not in v1.
- **Different starting money for each player.** `startingCash` is game-wide.

**D5 interplay.** Nothing here depends on `track/win`.
- Once D5 is on main, `fray-headhunter` may set Decapitation and `null-consensus` Domination (D5 holds for 180 s, the same as our 3:00). The match then ends when the goal is met. Each is a one-line change to its definition plus a new run of its headless case. The client judge stays the referee, so a change to the D5 rule (solar.io's pending 300 s card) does not move a medal.
- A D5 Surrender is a defeat, so it fails the challenge.
- **Merge order.** `track/win` and `track/profile-history` both edit `shell.ts` and `score.ts`, and `profile-history` adds a Profile menu entry. Slice B (section 6) rebases onto whichever lands first. The main menu then has 13 entries, and only the first 10 get number keys.

## 5. Tests

Tier: **Ordinary** (client only). The risky surface is `Shell2050.launch` / `start` (every 2050 game) because of the `RunKind` change, so `firstGameWiring.test.ts` and `firstGame.test.ts` must stay green unchanged.

- **Unit tests** (`apps/game/tests/theme2050/challenges.test.ts`). Write them first and show them red, then green.
  - **Judge.** Each goal kind meets bronze, silver and gold on hand-built facts and fails where it should: defeat, the limit passed, a broken hold. Earned medals stay latched.
  - **Tracker.** Synthetic events give the expected counts. Cases that must not count: a drone or the Depot's free Ferry dying, an `override` take, an enemy's own losses, a fogged enemy HQ resolved through the event owner map.
  - **Setups.** For every definition: equal slots under two different `random` functions; `setupProblems` empty; the map exists and has the starts used; `null-consensus` finds 8 objectives.
  - **Store.** Bad JSON, an unknown id, the wrong `v`, a worse result kept out, `challengeTotals`.
- **Headless** (`apps/game/tests/theme2050/challenges.headless.test.ts`, in `tests/slow-tests.txt`, one `it` per challenge so they can run in parallel).
  - The page's start path, as `firstGame.headless.test.ts` runs it (`SimHost`, `rulesSkirmishOf`, the compiled core map), with `autopilot` and `autopilotHuman: true` on slot 1. Each tick's snapshot and events go into the tracker.
  - **Starts:** no error posted, and the metric has moved by 3 game-minutes.
  - **Met:** the run reaches at least bronze through real sim events. The driver may use `debug.kill` / `debug.spawn` plus real orders to force the ending (for example, kill every counting enemy structure, or spawn Stalkers beside each objective and order the capture). Never hand-built facts.
  - **Failed:** the same setup with slot 1 idle reaches `failed`, by defeat or by the limit.
  - Log the game-minutes each case takes.
- **Tooltips** (`tooltips.test.ts`, solar.io 2026-11-13). Add the menu entry, every list card's Play, Back, the panel's Hide, pill and End challenge, and the result card's Keep playing, Restart and Challenges. `window.__tips.missing()` stays empty in the browser run.
- **Browser run** (Agent Brave, tester). Use a QA dev server on 7120–7139, `/?game=2050&qa=<tester>`.
  - Open Challenges, play **Clean Sweep** (1 pip) with real clicks only, and win.
  - Pass when `html[data-challenge="medal:<tier>"]` shows, the score note names the medal, and after a reload the list card shows the medal.
  - Allowed and banned QA hooks are as in `first-game.md` §4 (`setSpeed` allowed; `debug.giveMoney` only if logged; no autopilot, kill or debug orders).
  - Also check: a second, worse run does not replace the stored medal (End challenge, or lose quickly).
- **Evidence** goes in `docs/qa/challenges-browser-runs.md`, never `logs/`. The tester runs `npm run test-saves -- --check` once to show that no hash moved. No balance run.

## 6. Track split

| Slice | Who | Depends on | Lands alone? |
|---|---|---|---|
| A. `defs.ts`, `facts.ts`, `judge.ts`, `store.ts`, `challenges.md` words, unit and headless tests | coder | none | Yes; nothing visible |
| B. Wiring: `RunKind` in the shell, menu entry, plain list screen and panel, settings, score note, markers, tooltip entries | coder | A's types (stub them to start alongside) | Yes; playable with the default look |
| C. Look: list cards, medal badges (CSS or SVG only, no new licensed art), panel, result card, a medal chip by the score note | designer | B's `ChallengeView` and list-screen hooks, which can be stubbed | Merges after B |
| D. Browser run, hash check, `docs/qa/challenges-browser-runs.md` | quality-assurance-tester | B (C for the final run) | |

**No review page for solar.io.** Bronze, silver and gold are a convention, and the screens reuse the menu's card style and the coach panel. The real choices are content (the eight challenges and their tiers), and solar.io can override them in this file.

## 7. Open questions (defaults in bold; none blocks the build)

1. **Unlocks:** **all open**. The other option is a sequence: each pip level opens after one medal at the level below.
2. **Tier thresholds:** **the starting values above.** They are tuned after the headless logs and one human play of each challenge. A later change never takes away a medal already earned.
3. **Game speed and pause:** **allowed; judged on game time.** There is no leaderboard, so slow play only affects your own medal. Revisit with E7.
4. **A goal met mid-match:** **a result card with Keep playing.** Ending the match there waits for D5 (section 4).
5. **Tips during a challenge:** **held back**, as in the guided game. The other option is to show them and move the panel.
6. **Loaded saves and replays:** **plain skirmish, no medal.**
7. **Generals for Kiln, Fray and Null Directive** when they land: **challenges stay on `standard`.** Moving one to a general is a new id.
8. **Restriction challenges and a "start in progress" challenge** (a fixed opening needs a pinned opening seed in `launch`): **not in v1.**
9. **Menu position:** **after First game.** The alternative is just before Replays.
