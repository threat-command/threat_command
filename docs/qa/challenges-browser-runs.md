# Challenges browser run (D8), 2026-12-17

**Verdict: BLOCKED.** Clean Sweep was not won inside the QA budget, so the victory screen, medal persistence and reload checks were not reached. The parts that ran behaved as the plan describes.

- Served commit: `e743e8f62` (branch `track/challenges`), dev server `apps/game` vite on `127.0.0.1:7121`, stopped at the end of the run.
- Screenshots: `<qa shots folder, outside the repo>/tc-challenges/qa-*.png`.
- Test saves: `npm run test-saves -- --check` exit 0, all 12 saves `ok` (sim untouched, hashes did not move).

## Criteria

| Step | Result | Evidence |
|---|---|---|
| Main menu → Challenges | PASS | Menu item 03 opens the list: "No medals yet · 8 challenges" (qa-01-list.png). |
| Clean Sweep card | PASS | Argent, Calder Ford, Argent with 1 AI, $15,000; Bronze / Silver (≤15 lost) / Gold (≤6 lost) ladder; "Not tried" chip. |
| Play Clean Sweep starts a challenge match | PASS | `data-challenge="run:argent-clean-sweep"`, panel shows CHALLENGE CLEAN SWEEP, 0 units lost, Gold in reach (qa-02-start.png). |
| Box select, build, train with real mouse and keys | PASS (partial) | Mason selected by mouse click; Fusion Plant, Muster Point placed by mouse; Wardens queued with the R key (17 Wardens out by 5:26). |
| Win to victory screen (medal chip, `html[data-challenge]="medal:<tier>"`) | BLOCKED | Enemy grew to 37 objects by 5:26 game time while I had 17 Wardens. No attack-move was issued; not reached. |
| (a) list shows earned medal | BLOCKED | No medal earned. |
| (b) reload keeps medal | BLOCKED | Same. |
| (c) second run End challenge does not downgrade | BLOCKED | No stored medal to protect. |
| (d) Hide / pill | PASS | Hide folds panel to "CLEAN SWEEP 0 lost · Gold in reach · SHOW" pill (qa-08-pill.png); SHOW restores. |
| (d) Keep playing / Restart on result card | BLOCKED | Result card not reached. |
| (d) End challenge | PASS | `data-challenge="ended"`; the match continues as a plain skirmish, as the plan says (section 1). |
| (e) `__tips.missing()` empty on list, in game, after Hide | PASS | `[]` on the list, in game and in the pill state. Not checked on the score screen (not reached). |
| Units lost: panel vs own count | Not compared | 0 lost on both sides at the stop (no unit died). |

Stop figures (single run, two Clean Sweep starts): game time about 5:30, wall time about 12 min, about 45 browser actions, no money cheat used (`debug.giveMoney` not called), no `?autopilot=`, no `debug.*` kills or reveals, no `selectIds`, no orders via `debugCommand`.

## Notes a player would hit

1. **Foundry looked available but was refused.** It appeared lit in the build bar, then clicking it gave "Requires Ops Center" with no earlier hint. The bar should grey it out (or show the requirement) until it can be built.
2. **Stuck placement.** After a refused Foundry click, placement mode stayed armed and swallowed the next click on Muster Point until Escape. Escape clears it; the armed state should be obvious or cancel on the next click.
3. **Art not loaded.** Plant, Muster Point, Command Hub and units show as plain blue boxes (qa-04, qa-06, qa-11). Not checked whether they resolve after art finishes loading.
4. **Hover tooltip sticks.** After Hide, the tooltip "Open the challenge panel again" stayed over the top-left MENU area (qa-08). Minor.
5. **Clean Sweep needs a real army.** Easy AI reached 37 objects by 5:30 with a slower economy on my side. A player needs an economy plan, which the panel does not hint at.

## Not tested

Win path and everything downstream of a medal (a, b, c, the result card, score-screen tips, medal chip and `data-challenge="medal:…"`). Box select and attack-move were not used. Mid-match Keep playing / Restart. The score screen. Units-lost cross-check. Art-loaded visuals (box placeholders only).

## Logs

Dev server log was written to `logs/qa-d8-server.log` (gitignored). `logs/qa-d8-test-saves.log` holds the test-saves output.

# Run 2 (medal flow), 2026-12-17

**Verdict: PASS for the Clean Sweep medal flow.** Gold was earned by a real victory, the score line, chip and `data-challenge="medal:gold"` were shown, the medal was stored, and it survived a reload and an End challenge. Two items in the brief do not apply as written (see Not met as written).

- Served commit: `f4d3fdfae` (branch `track/challenges`, worktree `tc-challenges`), dev vite `apps/game` on `127.0.0.1:7121`, `GEN_PACKS_DIR` set to the threat_command packs folder. Models rendered on the first run-2 load. Server stopped at the end (PID 67012, port 7121 free).
- Screenshots: `<qa shots folder, outside the repo>/tc-challenges/qa2-01-victory.png` (score screen), `qa2-02-hide-menu-hover.png` (after Hide, hovering MENU).
- Hooks used, all logged: `__game.killStructures(2)` at tick 574 (QA close-out, enemy P2 structures only, no fight). `__game.app.client.setSpeed(8)` on the Overwatch run only. No `debug.giveMoney`, no `autopilot=` params (not needed: the challenge start from the menu does not carry them, so I drove the menu with real clicks).
- Victory at game time 0:19, 0 units lost (Gold). Own count of my trained units that died: 0 (I trained none and sent no orders). Score screen unit row: built 0, lost 0.

## Criteria

| Step | Result | Evidence |
|---|---|---|
| Menu → Challenges → Clean Sweep Play | PASS | `data-challenge="run:argent-clean-sweep"`, panel "Units lost 0 · Gold at 6 or fewer" |
| Win to victory screen | PASS | Score screen "Challenge Clean Sweep: Gold (0 units lost). Best: Gold." (qa2-01-victory.png); `html[data-challenge]="medal:gold"`; `.ch-chip--gold` on the score screen |
| Buttons on the score screen | PASS (per spec) | Keep watching, Replays, Back to setup, Play again, Main menu. Spec §1: a win goal ends with the match and gets a score-screen line, not a result card |
| (a) list shows the medal | PASS | After Main menu → Challenges: tally "GOLD 1 SILVER 0 BRONZE 0 of 8", Clean Sweep card `data-medal="gold"`, chip "Gold", "Best so far: Gold", medal rungs marked "earned" |
| (b) reload keeps it | PASS | `location.reload()` → menu → Challenges: same tally and card state |
| (c) second Clean Sweep, End challenge, no downgrade | PASS | Second start `run:argent-clean-sweep`, End challenge → `data-challenge="ended"`; reload → list still GOLD 1, card gold. (Lose path not run.) |
| (d) Restart restarts the challenge | NOT MET AS WRITTEN | No result card on a win goal (spec §1). The Overwatch defeat score screen also has no Restart button. Not reached on a mid-match goal (see below) |
| (e) `__tips.missing()` empty | PASS | `[]` on the list, in game, in the Hide pill state and on the victory screen |
| Units lost: panel vs own count | PASS | Panel 0, own count 0 |

## Hide and the stale tooltip (run 1, point 4)

Not reproduced. After Hide (pill "Clean Sweep 0 lost · Gold in reach · SHOW"), hovering MENU/F10 showed only "Open the game menu: save, load, options, quit. The game pauses. Esc or F10", and no "Open the challenge panel again" text existed in the DOM. Run 1's stale tooltip did not persist in this build, at least for a fresh pointer path (Hide click, then hover MENU).

## Not met as written, and not reached

- **Result card (Keep playing / Restart / Challenges) not reached.** It applies to mid-match goals (spec §1). I tried Overwatch (hold to 10:00 bronze) with no defences and no economy, and the AI destroyed my base at game time 4:53: "Challenge Overwatch: No medal". This is my play, not a product bug; the defeat ended the match. A mid-match medal (e.g. Overwatch bronze at 10:00) was not reached, so the result card and Keep playing are untested.
- **Panel `data-medal` on the victory screen.** The in-match panel is removed at victory. The score screen carries `data-medal` on the medal chip only.

## Observations (not challenge-blocking)

1. After a reload the main menu's faction selector changed from Argent to Kiln with no input from me (seen twice, before and after the Overwatch run). Not investigated; may be a pre-existing menu default.
2. The defeat score screen for Overwatch says "Challenge Overwatch: No medal." It has no way back to the challenge except Play again or Main menu. Spec §1 names Restart only for the mid-match card, so this is probably intended. Worth confirming with solar.io.

## Not tested

Lose path for End challenge (c), mid-match result card with Keep playing / Restart / Challenges, Restart as (d) describes it, the Silver and Bronze ladders, art-loaded visuals, `npm run test-saves`, and no test suite was run (no code changed in this run).
