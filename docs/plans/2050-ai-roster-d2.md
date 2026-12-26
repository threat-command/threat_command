# 2050 AI roster, D2: the computer builds, fires and buys everything it has

Status: design for track `ai-roster` (go-forward plan D2 and the AI defects of A1; solar.io, 2026-12-12: "Do it"). It continues `docs/plans/2050-ai-roster.md` (November); where the two differ, this page is the newer one.

## Where it stands (gate set, 768 games, `0b4690e9`; main `a33ca66ab` differs in docs only)

| | Argent | Fray | Kiln | Null Directive |
|---|---|---|---|---|
| never built | wall, Cipher, Command Hub, Forward Relay, Kite, Orbital Lance | Hailstorm, Hideout, Snoop, Tank Trap, War Rig, Wire | Airstrip, Bison, Blockhouse, Command Bunker, Flint, Forge Crawler, Hark, Hive, wall, Splicer | Herald, Ripper, Veto |
| powers never fired | Blind, Recall | Ghost Army, Camp and Hideout pack | Conscription, Smoke Line, Drill Yard pack | none |
| idle bank | 22% | 20% | 58% | 46% |

Cross pairings (first side's win rate): Argent v Fray 37.5, v Kiln 43.2, v Null Directive 36.5; Fray v Kiln 61.5; Fray v Null Directive 41.7; Kiln v Null Directive 54.3. Unfinished 25 of 768 (3.3%).

Why, by cause (each checked in the code):

1. **Not in the plan.** The build orders (`tools/content/ai/build-orders/*.json`) never name Kite, Cipher, Snoop, Wire, the Airstrip and its two aircraft, Blockhouse, Hark, Hive, Splicer, Ripper or Veto.
2. **Mode units.** Forward Relay, War Rig, Forge Crawler and Herald wait for `Mode Aggressive`. No AI picks a mode: the lobby or the harness sets it per slot, and the gate plays every side Defensive.
3. **The starting headquarters** is fielded in every game and never "built": the harness counts production and dozer builds only.
4. **One promotion set per faction.** Each plan lists one skill set, and the rival card of each pair (Blind, Recall, Ghost Army, Conscription, Smoke Line) is excluded by the card the plan buys. The engine already draws among up to five sets (`Economy.doUpgrades`).
5. **Gates no game reaches.** Orbital Lance and Hailstorm wait for 4,800 and 4,600 in the bank while the wave teams spend it.
6. **No rule.** Walls and tank traps (`defensiveWall`, skipped since November), scrap kits (`scrapKits`), packing a forward base, and six Kiln and Fray mechanics marked "FI-6b-AI" (`ramCharge`, `tether`, `grapple`, `yank`, `flashover`, `holdToClaim`).
7. **Hackers were taken out on purpose** (FI-8 D7: the Argent, Kiln and Fray hacker teams lost more money than they earned).
8. **Rules whose conditions never hold.** Tick 0 of 327 sides, Partisan 0 of 293, Stalker 0 of 384, Ark 0 of 41; no Fray infantry rides (0 of 2,338 minutes); Fray fields a detector in 2% of cases.

## The shape

**The build order stays the data, and a check keeps it complete.** The plan engine and the hand-written build orders stay. The doctrine's `composition` feature stays off: it fills a slot with the best-scoring unit, which narrows what is built, the opposite of this track's goal.

1. **Coverage check.** `npm run content -- check` and a test fail when a buildable unit or structure of a faction document is named nowhere in its build order and is not listed under a new key, `notBuilt: [{ "slug", "reason" }]`. The same for promotion cards (every purchasable science is in some set) and for a slug that is both built and listed. The key is seeded with today's gaps; each coder removes entries as it adds the unit. D2 is done when it holds only the three units being cut (C6) and anything solar.io exempts.
2. **What the AI favours is data.** Priorities, counts, gates and promotion sets are fields of the build order. Every new choice this track adds reads the build order too: `sciences` as a list of sets (one drawn per game from the AI's own random stream), `kits` (which scrap kit a Fray vehicle takes, by what the enemy fields), `walls` (which segment, how many, when). No doctrine file names a unit. A general is then an overlay on this file (teams added and removed, priorities and sets changed), and the coverage check runs once per general.
3. **Modes.** Mode units stay behind `requiresUpgrade: Mode ...`. Coverage is read over two gate runs, the gate as it is (Defensive) and `--gate --modes aggressive`; the win-rate table stays on the Defensive gate so it compares with November and with today. Generals absorb the modes later.
4. **Starting objects count as fielded** in the harness's "Never built" list and RU1.
5. **Hackers come back small.** One team of two per faction with a loss budget (the Null Directive's Tappers pattern), Tapping from home. It reverses D7 at a capped cost; C7 judges the price afterwards.
6. **Walls** are placed like a front defence, beside the defences and off the approach path, a few segments. The risk is pathing; it is judged on unfinished games.
7. **`support` and `purchases`** (written in November, never switched on) were measured once on the gate with both on (768 games, same commit as the baseline). Argent fell to 18.8 against the Fray, 4.2 against Kiln and 1.0 against the Null Directive (37.5, 43.2 and 36.5 without them): it bought 1,205 upgrades where it had bought 421 and had no money left for its army. Argent's infantry riding rose from 15% to 73%; the Fray still never rode and the never-built list did not change. **Both stay off.** Riding, detectors and upgrades are added as plan data instead.
8. **Idle money** is the harness's idle bank (minutes 2 to 8 with under 10 spare power and over 1,000 banked). Kiln and the Null Directive are fixed in the plan (power ahead of the draw, things to spend on), never by stats.
9. **Defects (A1).** Mire against the Null Directive: the team waits behind `unlessEnemy core` until B4 gives Mire an effect on machines. Blind reads only perceived enemies. The Null Directive's flush gets its test. The Easy-help rule is the documented default (`docs/plans/EASIER_DIFFICULTY_2026-11-08.md`, open question 1), so it goes to solar.io as a question.

No stat changes in this track: C7 tunes after it lands.

## Work split

| coder | owns | items |
|---|---|---|
| core | `packages/mapkit/cli/balance`, `tools/content` check, `doctrine/visionPowers.ts`, walls | starting objects counted; coverage check and `notBuilt`; walls for Argent, Kiln and the Fray tank trap; Blind |
| argent | `argent.json`, Argent doctrine files | Kite, Cipher, Orbital Lance, Forward Relay; promotion sets; Lancer, Mender, Vigil; riding |
| kiln | `kiln.json`, Kiln doctrine files | Airstrip, Flint, Bison, Blockhouse, Hark, Hive, Splicer, Forge Crawler; promotion sets; Drill Yard pack; idle bank |
| kiln-abilities | new doctrine files for the six unused mechanics | Ram Charge, harpoon, Vesper's three, hold-to-claim |
| fray | `fray.json`, Fray doctrine files | Hailstorm, Snoop, Wire, War Rig; promotion sets; kits; Tick, Partisan, Ark; riding; packs; Mire |
| null | `null-directive.json`, Null Directive doctrine files | Ripper, Veto, Herald; Hack readiness; Stalker; flush test; idle bank |

Shared doctrine files (`abilities.ts`, `mechanics.ts`) take additive hunks only. Generated files (`skirmishAi.json`, `docs/qa/2050-ai-roster.md`) are rebuilt in each branch and rebuilt again at merge, never hand-merged.

## Measurement

Each merged batch is judged on the gate on kamino (Defensive, then Aggressive for coverage), against the table above: the six pairings, unfinished games, idle bank, never built, never fired, RU1 to RU6. RU2 and RU4's stricter thresholds are reported, not pass conditions.

**Done when** (track brief): on the gate set no buildable unit or building is never built and no power never fired, idle bank is under 25% for every faction, unfinished games are at or under 3.3%, and `npm run test:full` is green. AI plan changes move the 2050 scenario hashes and the test saves: they are re-recorded once on the hand-over commit, and the merge owner regenerates at merge.

## Closing a won game (track `ai-roster-close`)

Gate `d28ab2df1`: 28 of 768 games reach the 30 minute limit (16 before the roster work), 23 of them with Kiln. The side far ahead had an army and a bank and did not finish. Two causes, read from reproduced games (the last ten minutes: each team's hook, member states and distance to the enemy, and the units that belong to no team):

1. **A sent wave team never goes again.** The attack hook is one-shot and only a reinforcement of an auto-reinforced team arms it again (`Teams.rearmHooks`, `f87a0d22b`). A team whose hunt ended, or whose members stopped where an attack-move left them in the `guard` state, stands idle for the rest of the game. It also keeps its slot (`maxInstances` 1), so no team of that kind is built again and the bank grows. Argent v Kiln gen-S-6 seed 3 at minute 29: Wave Field, Shade, Gunship and Air teams idle with spent hooks, 10 Wardens idle, `nextBuild` empty, bank 4,054 and rising.
2. **Kiln's Wave Hive team churns Levies into the default team.** The team (a Hive at 1,550, four to six Levies, a Breaker) is queued over and over; the Levies are cheap and finish, the Hive is not paid for within the 60 seconds, the team is disbanded and its members go to the default team, where nothing uses them. Kiln mirror gen-S-3 seed 5 at minute 29: 13 Levies and 2 Breakers in no team; Kiln v Kiln gen-S-8 seed 1: 27.

Fixes (2050 plans only):

- `rearmAfterEscalation` (all four build orders, 120 = minute 20 at Normal) adds the global script `Rearm Waves`. Its action `skirmishRearmWave` arms again every active team with no sequence running whose live members are all idle, on guard or moving out of the way (`Teams.rearmSettled`). It is a global script, not a second hook per team: an armed second hook counted every sent team as still staged (`stagedValue`) and moved the massed push from the first minute.
- The Wave Hive team needs 1,700 in the bank (`needsCredits`), so the Hive is paid for before the Levies are built.

Not changed: the 60 second queue limit, the targets a launched wave picks, and the Null Directive bank that stays unspent while its wave teams stand (Null Directive v Kiln gen-S-2 seed 6 held 18,000 to 22,000 with four wave teams built and the other roster teams not).

## Hand-over state (2026-12-13)

Gate set, 768 games, Defensive, $10,000 start. All four runs predate main's strike hole (`0f76f707c`) and the turret batch; the merge owner reruns the gate after both are on main.

| | combat `60344bcc0` (before D2) | roster `d28ab2df1` | A `d7b69c8d9` | B `d27a8c007` (handed over) |
|---|---|---|---|---|
| unfinished | 16 (2.1%) | 28 (3.6%) | 47 (6.1%) | 46 (6.0%) |
| of them Kiln mirror / other | 1 / 15 | 10 / 18 | 22 / 25 | 20 / 26 |
| mean length | 13:55 | 16:12 | 15:32 | 15:29 |
| Argent v Fray | 35.4 | 40.0 | 33.3 | 33.3 |
| Argent v Kiln | 54.2 | 37.5 | 30.2 | 26.0 |
| Argent v Null Directive | 32.3 | 36.5 | 22.9 | 22.9 |
| Fray v Kiln | 62.5 | 69.8 | 77.1 | 72.9 |
| Fray v Null Directive | 51.6 | 52.6 | 45.8 | 44.8 |
| Kiln v Null Directive | 68.1 | 49.0 | 38.9 | 51.6 |
| Argent / Fray / Kiln / Null Directive wins | 40.6 / 59.6 / 50.3 / 49.5 | 38.0 / 60.8 / 47.2 / 54.0 | 28.8 / 63.2 / 43.9 / 64.1 | 27.4 / 61.5 / 50.9 / 60.3 |
| idle bank, Argent (minutes 4 to 8 alone) | 22.7 | 30.8 (17.6) | 28.9 (12.7) | 28.5 (12.4) |
| idle bank, Fray | 17.3 | 21.0 (16.9) | 21.1 (17.1) | 20.7 (16.8) |
| idle bank, Kiln | 58.3 | 20.8 (6.3) | 20.9 (6.4) | 20.2 (5.2) |
| idle bank, Null Directive | 47.7 | 12.2 (10.8) | 13.9 (11.9) | 13.9 (11.9) |
| never built | 25 units and buildings | the four mode units, Barricade | the same | the same |

A is the roster with the upgrades, the Argent spare-power step, main `946b2e903`, the power fixes and the Null Directive base layout. B is A plus "Closing a won game". The four mode units (Forward Relay, War Rig, Forge Crawler, Herald) are built in the Aggressive run; Barricade is cut (C6). Every power is fired by some side.

### Met

- No buildable unit or building is never built over the Defensive and Aggressive runs together (the Ark is built in Defensive games only).
- No power is never fired. Two unit abilities are never used, both captures with nothing to capture on generated maps: Partisan 0 of 288 holders, Stalker 0 of 384.
- Idle bank is under 25% for the Fray, Kiln (58.3 before) and the Null Directive (47.7 before).

### Missed, by ruling of the merge owner (2026-12-13)

1. **Argent's idle bank, 28.5% against the 25% line.** In minutes 2 and 3 Argent saves 2,000 for the Ops Center with about 1 spare power, and the harness counts a bank over 1,000 with under 10 spare power as idle. Minutes 4 to 8 alone are 12.4%. Seven other openings were measured (72 games each, v Fray / v Kiln / v Null Directive): moving the walls later brings idle to 15 to 17% and costs 25 points against the Null Directive (45.8 to 20.8), because the early wall keeps the builder off the second plant long enough for the bank to pay for two Sabres. The opening that holds the Null Directive pairing was kept.
2. **Unfinished games, 46 against 16 before D2 (the line was "not above the baseline").** 20 of the 46 are the Kiln mirror. It is an even, long game on every tree since the roster (mean 26:00 to 27:06 against 17:33 before; 35 of 48 games pass 25 minutes; the unfinished ones end level, armies about 14,500 against 10,000 and structures 11 against 10; a Fusion Silo stands on about 30% of sides). The count doubled from 10 to 20 when the upgrades were bought (`de74e706d`), 22 with main. Outside the Kiln mirror: 15 before D2, 18, 25, 26; 9 of them Argent v Kiln.
3. **Argent v Null Directive, 22.9 (32.3 before D2, 36.5 on the first roster gate).** Read on the two pairings alone, commit by commit (Kiln mirror 48 games, Argent v Null Directive 96 games):

| commit | what it adds | Argent v Null Directive | Kiln mirror unfinished |
|---|---|---|---|
| `08c477b35` | roster | 36.5 | 10 |
| `de74e706d` | upgrades bought | 33.3 | 20 |
| `8d09a21df` | Argent spare-power step | 34.4 | 20 |
| `9f8e64692` | main `946b2e903` (Mine Sweep removed, lobby and manual, perf-a6) | 25.0 | 22 |
| `87649d051` | power fixes | 26.0 | 22 |
| `d7b69c8d9` | Null Directive base inside its pad (14 Reactors where some were refused) | 22.9 | 22 |

Nine of the fourteen points arrived with main, not with a change of this track. Argent's Hardline use is flat across that merge (20 of 96 sides before, 18 after: the card check was already on this branch). What the merge changed in a match is the Mason and Rigger (no `canAttack`, no sweep weapon) and perf-a6's victim search and aura sweeps. Measured at hand-over on five trees, 192 games each, it is neither: the nine points are seed noise. Argent v Null Directive reads 33.0 before the merge, 30.2 with only the Mine Sweep rule files added, 27.6 on the tip, 31.8 on the tip with `canAttack` back and 28.1 with the Hardline card check removed; the two halves of the seeds give 22.9 and 32.3 on the same tip. Paired game by game, no change moves more games one way than the other (+36 -42, +34 -26, +3 -2). 96 games carry a standard error of about 5 points, so single steps of 1 to 3 points in this table are noise.

### Owed to the final balance pass (C7)

1. **Kiln games end sooner.** Candidates: the Fusion Silo earlier, fewer walls or Blockhouses, the 1,585 unit hunt Argent runs from any Kiln victory structure, the Null Directive's unspent 18,000 to 22,000 bank while its wave teams stand.
2. **Argent's opening against the Null Directive.** On Normal Argent loses both pylons before 5:00 on 2 of 7 lobby seeds; two early Sabres are what holds.
3. **Powers that are owned and rarely pressed.** Blackout against the Fray (7 of 17 sampled games build it and do not fire; the fire condition is three units engaged within 450 of an enemy structure), Recall (the card arrives at minute 18 at the earliest), Coolant Burst, Contagion (1 side), the forward-base packs (Cache 6, Camp 6, Ark 7 sides), superweapons (Fusion Silo on 21 to 30% of sides).
4. **Captures.** Partisan and Stalker have nothing to capture until generated maps carry neutral buildings (B1).
5. **Kiln on Ashgrove seed 61** no longer breaks a perimeter in 15 minutes (lobby-manual's finding).
6. **`support`** stays on for Kiln only and off for the rest; the Easy-help table is untouched by this track.
