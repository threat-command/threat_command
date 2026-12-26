# Guided first game: browser QA runs (D1)

Agent Brave runs of the guided first game (`docs/plans/first-game.md` section 4), moved here from `logs/verification.log` (gitignored; the release provenance gate refuses a tracked `.log`).

```text
=== D1 guided first game, tester run 2026-12-17 (branch track/firstgame, served commit fd2377edd) ===
server: vite dev on 127.0.0.1:7120 (GEN_GAME_MODE=dev), stopped by PID after run
browser: Agent Brave tab, qa=tester-fg; isolated-context tab for fresh origin (closed)
start 14:03:55Z (08:03 CST); end of browser run ~14:13Z

Browser run (real input: page.mouse / keyboard / .cb-btn clicks; qa hooks used: objects(), screenOf(), selected(), app.client.setSpeed(3|6); no autopilot, damage, kill, selectIds, debugCommand; no giveMoney)
step timeline (approx, wall clock Z):
  14:05:07 First game clicked (menu entry)
  14:05:24 Step 1 welcome -> Start (step 2 reached)
  14:05:43 Step 2 select builder: canvas click on Mason (1 action)
  14:06:06 Step 3 power complete (Fusion Plant: button + canvas place)
  14:06:21 Step 4 depot placed (button + canvas place); 5 completed during next 20 s wait, not observed on screen
  14:06:46 Step 6 reached (step 5 counted done)
  14:07:08 Step 6 muster point placed (first canvas click on command-hub footprint was rejected: "Command Hub is in the way")
  14:07:26 Step 7 reached (muster point selected by canvas click)
  14:07:42 Step 7 train: 3 Warden + 2 Lancer via .cb-btn--coach
  14:08:00 Step 8 reached (step 7 complete, 3 Warden + 2 Lancer)
  14:08:12 Step 8 box drag (5 units), Shift+A, click on enemy base (after camera pan with arrow keys)
  14:09:10 Step 9 WIN reached (step 8 complete)
  14:09-14:13 Step 9 not completed: 2 units lost, retrained 4 Warden + 4 Lancer, sent 7 in two attack-move orders.
              enemy objects 49 -> 25; enemy counting structures remain (CommandHub, Mason, FusionPlant x3, MusterPoint, Foundry, RelayPylon x2, FlightDeck).
              army went idle at enemy perimeter by 14:11; not recovered within the run budget.
result: FAIL (html[data-first-game=done] not reached; no score screen; victory not reached)
action count: approx 45 (clicks, drags, keys, evaluates excluded)
__tips.missing(): [] at every check

Fresh origin (isolated browser context, qa= absent): terms dialog shown; after Accept the guided-game offer appeared (Not now button); after reload the offer did not reappear. PASS.

test-saves --check: 12/12 ok, exit 0 (sim/saves not moved).
vitest apps/game/tests/theme2050/firstGame.headless.test.ts: 1 file, 1 test passed.

screenshots: <qa shots folder, outside the repo>/tc-firstgame/qa-welcome.png, qa-step4.png, qa-mid-step6.png, qa-step9.png, qa-fresh-offer.png, qa-fresh-origin-menu.png (no score screen: victory not reached)

== QA run 2 (tester-fg2) 2026-12-17 08:22-08:30 CST ==
served commit: eafc4a49e (dev server 127.0.0.1:7128, vite from apps/game, stopped by PID after run)
browser: Agent Brave tab qa=tester-fg2, real mouse/keys (page.mouse, Shift+A, Escape, .cb-btn--coach clicks, minimap ring click). Hooks used: __game.objects()/screenOf()/selected()/outcome(), __tips.missing(). Not used: ?autopilot=, debug.damage/kill, selectIds, debugCommand, giveMoney (not needed; cash never stalled).
step timeline (page-clock seconds from load, approx):
  t=20   menu "First game" clicked; step 1 Start -> step 2
  t=32   step 2 done (click Mason); step 3 "build power"
  t=37   step 3 done (Fusion Plant button + canvas place)
  t=47   step 4 depot placed (button + canvas place); step 4 completes when depot builds (~t=96)
  t=96   step 5 "money comes in" (passive, ~20 s)
  t=118  step 6 "muster point" (button + canvas place; first placement click landed under coach panel, ignored)
  t=152  step 7 "train an army" (select muster point via ring; 4 Warden + 4 Lancer via .cb-btn--coach)
  t=200  step 8 "attack" (8 units; box drag, Shift+A, minimap ring click to jump camera, ring click)
  t=251  step 8 done (units engaged on attack-move: health dropped to 0.98, moved toward ring)
  t=268  step 9 "win": ring clicked again after army idled; units moved
  t=304  army 7, ring moved to next building (mid-run ring on a different building)
  t=317-363 army 5 -> reinforced: 2 Warden + 2 Lancer via command-bar buttons (no coach train button in step 9)
  t=395  outcome victory, enemy objects 0; html[data-first-game=done], data-steps-done=9
result: PASS
action count: approx 60 (clicks, drags, key presses; evaluates excluded)
wall time: ~7 min (08:22:27 -> ~08:29:30 CST), well under 25 min budget
__tips.missing(): [] at every check
screenshots: <qa shots folder, outside the repo>/tc-firstgame/qa2-welcome.png, qa2-step2/3/4/6.png, qa2-step8-camera.png, qa2-step9-ring.png (ring on a building), qa2-step9-mid.png, qa2-score-final.png (VICTORY, "First game complete.")
stuck points for a new player (none blocking):
  - step 9 ring target changes as buildings die; the mid-run screenshot shows the ring on a new building after the first one fell.
  - after step 8 the army stops short of the ring; re-issuing Shift+A + ring click engaged them (verified by movement and health change). The copy covers this.
  - step 6: clicking on the muster footprint near the Hub selects the Mason, not placement; the first ground click under the coach panel is silently ignored. Minor.
  - step 9 has no coach train button; the player must use the command-bar Warden/Lancer buttons. The copy says "select the Muster Point and train more" which is enough.
  - a rank-3 promotion modal appeared mid-run over the right side of the map; it did not block the ring or the coach.
  - the 8-unit army was not enough to finish alone; it lost 3 units and the win came after reinforcing with 4 more units. The copy's "keep training" path worked.
```
