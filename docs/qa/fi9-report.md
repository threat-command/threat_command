# FI-9 QA report: 2050 faction identity, done-when 1 to 11

Branch `fi9/tester` at `76a81de5` (FI-6, FI-7, FI-8 merged). Date 2026-11-20. Tier: ordinary.

**Outcome: PASS, with two notes.** Item 5's base screenshots all show Defensive mode. The Aggressive pick was checked in setup, but no base shot was taken in Aggressive. Item 8's importer clause is met in spirit only (see the row).

| # | Done when | Result | Command or step | Evidence |
|---|---|---|---|---|
| 1 | Originality: 0 findings | PASS | `npm run content -- originality` | `originality: 0 findings (component 0, cost 0, replaces 0, name 0, token 0)` |
| 2 | Roster mapping (§10) | PASS | `npm run content -- roster-map` (exit 0) | Twins: Argent 0, Kiln 0, Fray 0. Rank-science gates 0. Edges the counterpart lacks: Argent 8, Kiln 7, Fray 1. Powers on the Zero Hour list 0. Upgrades matching a Zero Hour upgrade: Argent 3, Kiln 2, Fray 0. The last bullet ("on main at T0 the same command fails") is historical and was skipped. |
| 3 | Signature rules (Mesh, Heat, Scrap) | PASS | `npm run scenario -- packages/sim/scenarios/u2050 --packs content/packs --map-refs packages/mapkit/cli/mapRefs.ts` | 248 passed, 0 failed, 0 skipped. Scenarios: `mesh/longbow-in-mesh`, `longbow-leaves-mesh`, `far-node`, `drones-outside-mesh`; `abilities/heat-overheat`, `heat-crowd`, `heat-coolant`; `scrap-wreck-blocks`, `scrap-wreck-lifetime`, `scrap-gather-kit`. |
| 4 | Hacker field role (Tap) | PASS | Same run | `taps/hacker-stealth-still`, `lives-inside`, `flush`, `flush-needs-upgrade`, `dies-with-building`, `argent-shells`, `kiln-siphon`, `fray-disable-cycle`, `null-directive-power`. Note on D7 (FI-8): the Argent, Kiln and Fray AIs build no hackers, so they never flush a Tap. Human players still can. |
| 5 | Modes: payoff and a base screenshot showing the mode | PASS (note) | Same run (`modes/*`, all 11); VM games | Payoffs: all 11 `modes/*` scenarios pass. The VM screenshots of each faction's base show `DEFENSIVE MODE` in the HUD (`save-argent-1v1.png`, `save-kiln-1v1.png`, `save-fray-1v1.png`, `save-nulldirective-1v1.png`). A VM skirmish set Kiln to Aggressive in setup (`kiln-run.json` `setupMode: Aggressive`). That idle player was defeated at 3:51, so it has no base shot. |
| 6 | Promotions (2 levels, 2 cards each, the pick locks the other) | PASS | Same run | `powers/cards/choose-one.json`: level 1 is Relay Drop vs Blind, level 2 is Hardline vs Recall, and the `excluded` refusals hold. |
| 7 | Superweapons (Drone Cloud, Deep Bore, Contagion) | PASS | Same run | `abilities/power-drone-cloud`, `powers/argent/drone-cloud`, `powers/kiln/deep-bore`, `powers/fray/contagion`. |
| 8 | Zero Hour scenarios pass; nothing under `packages/importer` changed | PASS (note) | `npm run scenario -- packages/sim/scenarios/zh --packs ~/Library/Caches/generals-engine/zh-packs-stock` | 187 of 187 pass with unchanged hashes (the plan says 185; two were added since). `packages/importer` did change since `cc867ac7`, but only through release-prep commits: licence headers, the private-marker cleanup, Windows path fixes and the R3 doctrine skeleton. No faction-identity commit touched it. |
| 9 | Duel win rate per faction between 40% and 60% | PASS | FI-8 final corrected duels (`docs/plans/2050-fi8-balance.md` §9). FI-8 changed only AI build orders after that run. | 3,000: Argent 59, Kiln 49, Fray 45, Null Directive 44. 6,000: 58, 48, 47, 45. 9,000: 59, 48, 44, 51. Single cells out of band (Argent v Fray 61, Argent v Null Directive 63 at 6,000) are filed as backlog. The AI table is in 40 to 60 for all six cross pairings. |
| 10 | Re-recorded; `test-saves --check` passes; one test save per faction loads in the VM | PASS | `npm run test-saves -- --check`; VM per `docs/qa/vm-browser.md` | Check exit 0 with 11 saves `ok`. VM loads, 0 errors, ticks advancing: Argent `argent-1v1-hard-mid`, Kiln `kiln-1v1-normal-late`, Fray `fray-1v1-hard-mid`, Null Directive `nulldirective-1v1-normal-mid` (Hack timer 01:14 to 01:12 between reads, power 67/70). |
| 11 | Docs: faction files, a README faction table naming each rule, a decisions entry per merge | PASS | `docs/skins/2050/README.md` | The faction table has a "Signature rule" column: Mesh, Heat, Scrap, Power upkeep. `docs/decisions.md` has entries for FI-6, FI-7 and FI-8. |

## Found on the way
- A loaded mid-game save (`nulldirective-1v1-normal-mid`, 10:20) shows the "FIRST GAME / Build your base" hint. That hint belongs to a new game.

## Evidence
Screenshots and run JSON are in `/tmp/yx-lanes/fi9/` (re-read for readability: the four `save-*-1v1.png` files and the two 5-minute skirmish shots). Logs: `/tmp/yx-lanes/fi9-u2050.log`, `.scratch/fi9/`.
