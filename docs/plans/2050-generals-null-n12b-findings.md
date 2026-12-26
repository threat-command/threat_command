# N12b findings: the War Factory audit and why the Null Directive loses to Argent

Measured on `4f28f93c4` (the gated landing candidate) plus the audit test. Diagnosis only: no tilt numbers were changed.

## 1. War Factory audit

`u2050.obj.WarFactory` drops the holder's faction group every 60 s. Every general of every faction was checked against `tools/content/generals.json` (`removes`) with the group it is actually dropped (its own `byGeneral` entry, else the faction default):

| faction | default group | generals and what they remove | result |
|---|---|---|---|
| Argent | Warden x2, Dart | Skyward (vigil, longbow, kite), Hardlight (comet, shade), Netrunner (vigil, needle) | clean |
| Kiln | Levy x3 | Ironclad (flint, bison, airstrip), Host (anvil, pyre), Firestorm (hive, blockhouse) | clean |
| Fray | Partisan x4, Razor | Wreckers (ark, mire), Ghost Cell (sling, magpie), Sky Rats (rattler, trojan) | clean |
| Null | Stalker x4, Ripper x2 | Swarm (mandate, auger), Colossus (**ripper**, spindle), Grid (auger, phalanx) | Colossus only, fixed in N12 part 1 (Stalker x4, Phalanx x1) |

So no further group was needed. The check is now a test (`tools/content/tests/generals.test.ts`, "the War Factory objective drop"): for all 12 generals it fails if the dropped group holds a unit the general removes, and it reads the committed rules, so a new general or a changed default is caught. It fails with `colossus is dropped a unit it removed: expected ['u2050.Ripper'] to deeply equal []` when the Colossus entry is taken out (shown once, then restored).

## 2. Why Null loses to Argent

**Short answer: it is real, it is not start position, and it is not new with the generals.** Standard Null wins about 25% against Argent (9 of 36, Wilson 95% 13 to 41).

### (a) Start position

36 games, Standard v Standard, normal:normal, map seeds 1 to 6 (size S), sim seeds 1 to 3, both starts (`logs/bal-a`, `logs/bal-b` in this worktree):

| Null in start | Null wins |
|---|---|
| 1 | 3 of 18 |
| 2 (the tuner's `--starts as-listed` order) | 6 of 18 |

Start 2 is, if anything, kinder to Null; at n=18 the difference is noise. The tuner's all-start-2 runs do not explain the gap.

### (b) Against earlier trees

Null win rate against Argent from the kamino gate logs (96 games each, both starts, Standard generals), from the `generals.json` and `matches.json` of each run:

| tree | Null v Argent |
|---|---|
| `904dc1ba2` (12-16, main before the Null pass) | 35% |
| `295eb8ad4` (12-17 04:54) | 66% |
| `647000e11`, `c359f0e20` (null-pass rounds 2, 3) | 55%, 53% |
| `d4d97e079` (null-pass tune pinned and re-recorded) | 45% |
| `754e1881a` (F1, later reverted) | 32% |
| `78f484565` (null-pass P1 + fray-ai merge, F1 reverted) | 27% |
| `7e06cfcba`, `d2c8356a2` (main, 12-17/18) | 22%, 21% |
| this tree (`4f28f93c4`), 36 games | 25% |

The pre-generals main is already at 21 to 27%. The generals work did not move Standard Null; the gap opened between `d4d97e079` (45%) and `78f484565` (27%). That window holds the imported Fray tree, the Argent saveUp AI change (`076c97264`, `8747653ea`) and the map generator move to v2.1 / 1.10.0 (`dda7ecadb`, `3c04b0f13`). I did not isolate which one; replaying `d4d97e079` and `78f484565` on the same 8 map seeds on kamino would. The other Null pairings on `78f484565` are in band: Kiln 52%, Fray 57% (Fray 59% on `0293726ee`). Argent is the only outlier.

### (c) Where the gap comes from (36 games, this tree)

Per side, means over the games:

| | Argent | Null |
|---|---|---|
| income at minute 5 / 10 (supply per min) | 2,986 / 3,320 | 3,962 / 3,592 |
| money spent | 68.7k | 69.0k |
| army value at min 3 / 5 / 10 / 15 | 8.6k / 8.6k / 14.4k / 20.8k | 5.7k / 11.7k / 12.0k / 11.6k |
| units built | 53 | 118 |
| value killed / lost | 53.5k / 40.7k | 33.2k / 63.3k |
| power brown-out | 1.2 min | 2.8 min |
| rank 3 / 4 / 5 median | 6.4 / 8.5 / 13.4 min | 8.2 / 14.6 / 17.9 min |

- **Not economy.** Null earns more than Argent (3,900 against 3,000 a minute) and spends the same.
- **It is the trade.** Null kills 0.52 of the value it loses to Argent (0.89 against Kiln, 0.92 against Fray on `78f484565`). Equal spend, twice the units, and Argent's army value keeps growing (14k at 10 min, 21k at 15) while Null's stalls at 12k.
- **What dies to what.** 843 Stalkers built, 1,455 killed (Needle 475, Dart 310); 617 Rippers built, 975 killed (Needle 277, Dart 177). Argent's top killers of Null units are Needle 1,288, Dart 917, Comet 429, Sabre 372. The Needle (670, 105 hp, rail round pierces up to 3 infantry in a line) is the Argent counter to a Null army that is mostly infantry (Stalker, Ripper, Spindle, Packet, Mite). Argent builds 130 Needles and loses 39. Null's best killer is the Mandate (932 kills of Argent units, 1,615 money, first built at about 4 min), then Spindle 381.
- **Power.** Null browns out for 2.8 minutes a game against Argent (3.7 on `78f484565`; 4.8 against Kiln, 2.7 against Fray), so this is general to Null, not an Argent matchup effect, but it is a cost Argent does not pay.
- **Ranks lag.** Null reaches rank 4 at 14.6 min (target about 12) and rank 3 at 8.2 (target about 7); it reaches rank 4 in only 21 of 36 games and rank 5 in 12 (partly because it loses first). Argent has rank 5 at 13.4 min.
- Null wins are short (median 13.8 min) and losses long (19.2): Null is an early-pressure faction that falls off.

## 3. Recommended tuning plan

Goal: Standard Null v Argent from about 25% to 40 to 50% while Kiln (52%) and Fray (57%) stay at 45 to 58%. Fray has about 8 points of room, so a general Null buff is affordable; one aimed only at Argent is not available in the data (the loss is the infantry-v-Needle/Dart trade). Try in this order, each as its own gate cell on the kamino balance gate, and keep a step only if Null v Argent moves up with Kiln and Fray inside 45 to 58%:

1. **Isolate the regression first (no change).** Replay `d4d97e079` against `4f28f93c4` on the same gate set. If `d4d97e079` still reads about 45%, the cause is in the window above and may be a map or Argent-AI change rather than a Null number; fix that before adding Null buffs.
2. **Rank 4 earlier (cheap, small side effects).** `assignments.json` Null ranks: 410 to 380 (rank 3) and 1150 to 1000 (rank 4); 20 and 1750 unchanged. Aim: rank 3 at about 7 min and rank 4 at about 12 in the 36-game read. Expect a few points.
3. **Infantry survivability against the pierce.** `tuning.json` null-directive: Stalker hp 145 to 165, Ripper hp 80 to 95, Spindle hp 90 to 105 (about +14 to +19%). Target: Stalker killed per built from 1.7 to about 1.4 and the value trade from 0.52 to about 0.7. Hypothesis: a bigger lever than step 2.
4. **Power.** Null Reactor output 6 to 7 (or Stalker and Spindle upkeep 2 to 1.5 if fractions are allowed). Target: brown-out under 1.5 min a game. Hypothesis, untested here; Kiln, where Null browns out longest, should gain most, so watch it.
5. **Only if still under 40%:** Needle-facing change on the Argent side is out of scope for the Null tilt; note it for solar.io instead (Needle pierce 3 to 2).

Measure each with `--gate` on the Argent, Kiln and Fray Null pairings, the same options each time, and read start-1 rate, value traded and brown-out minutes from `report.md` and `matches.json` (the three tables above are built from those fields: `recording.sides[].minutes`, `valueKilled`, `valueLost`, `brownOutTicks`, `rankAt`, and `recording.matrix`).

## Limits of this read

- 36 games: the interval on 25% is 13 to 41%, wide enough that steps 3 and 4 need the full gate to confirm.
- Standard generals only; Swarm, Colossus and Grid against Argent are in the queued gate on `4f28f93c4`.
- The 4/5 minute army values are the balance recorder's `army` field at each minute (unit value on the field).

## N12b round 2 (hoth, 36-game Standard Null v Argent cell: map seeds 1-6, size S, sim seeds 1-3, both starts)

Every run is deterministic (the same cell replays to the same result), but at n=36 any code change reshuffles the games, so a move of one or two wins is noise (Wilson width about 30 points).

| tree / change | Null wins (v Argent) |
|---|---|
| `d4d97e079` (null-pass tune pinned; Null has the old modes, `defensive`) | 22 / 36 |
| `461860e43` (Fray import, fray-ai branch) | 14 / 36 |
| `461860e43` with `kiteForward.ts` put back to the pre-import file | 14 / 36 |
| `461860e43` with `rubble` removed from the three infantry locomotors | 14 / 36 |
| `076c97264` (Argent saveUp, fray-ai branch) | 13 / 36 |
| `f67e2139a` (this branch, baseline) | 9 / 36 |
| baseline with both saveUp holds disabled (`saveFor`, `saveForTechStructure`) | 9 / 36 |
| ranks 410 to 380 and 1150 to 1000 | 9 / 36 |
| Stalker 145 to 165, Ripper 80 to 95, Spindle 90 to 105 (ranks reverted) | 10 / 36 |

Not run: Kiln and Fray cells, Swarm/Colossus/Grid cells, Reactor output 6 to 7 (the 6 lives in `assignments.json` text and the Grid Lease numbers, not in `tuning.json`; needs a deliberate edit). No change was kept; the tree carries no tuning edit from this round.

What this says about the regression:
- The fray-ai side branch (`781555aa7` through `83520be3d`) forked before the null-pass tune, so its readings (14/36, 13/36, 36 to 39%) are an untuned Null, matching the 35% the doc records for `904dc1ba2`. They are not "d4d97e079 plus the import" and do not isolate the import.
- The Fray import's shared-engine changes that touch non-Fray units were tested and are not the cause: the Kite AI rewrite and the `rubble` surface on infantry locomotors each leave the cell at 14/36 (the game lengths move, the wins do not). The plow, infantry-pass, bunker-buster and eat-wreck code is gated on components only Fray content carries.
- Disabling the Argent saveUp holds on the current tree leaves 9/36 exactly, so the Ops Center / Logistics AI change is not what holds Null at about 25% here.
- Still open: the cell reads 61% on `d4d97e079` and 25% now. The remaining suspects are the actual merge `78f484565` (null tune combined with the import; replay it on this cell) and main's other changes between it and this branch. A bisect over the first-parent line (`d4d97e079`, `78f484565`, this tree) at 72+ games per probe is what is left; 36-game probes cannot separate a few wins.

Tuning: rank thresholds did nothing to the win count (median game 17:59 to 18:54); the hp bump moved one win (25% to 28%). Neither counts at n=36. Steps 3 (bigger hp) and 4 (power) and the Needle note (step 5) stay open; a 36-point swing from the 22/36 reading suggests the regression, not a Null number, is the lever.

## N12b round 3: the cause (architect probes, hoth, same 36-game cell)

**Cause: Argent's wave hold for the Ops Center**, added by `076c97264` ("Argent saves for its Ops Center and the Logistics AI") and reaching Null's line through the merge `e7a333de3`. That commit put `"Build Tech Center"` in the `savesFor` list of every Argent wave team (`tools/content/ai/build-orders/argent.json`). The generated plan (`skirmishAi.json`) then adds a third gate to every Argent `Wave * Condition` script: once escalation reaches 8, a wave forms only if Argent has an Ops Center or holds 2,100 credits or less. Round 2's "saveUp holds disabled" probe turned off only the code holds (`saveFor`, `saveForTechStructure`). The wave gate lives in the generated plan, so it stayed on, and that probe could not see the cause.

The 461860e43 and 076c97264 readings in round 2 are on the fray-ai branch, which forked from `904dc1ba2` before the null-pass tune. So "22 to 14 at the Fray import" compared an untuned Null with a tuned one. The real first-parent step is the merge.

| probe (Standard Null v Argent, 36 games) | Null wins | Argent Ops Center (median) | first Needle | Needles built / game | Needle kills / game | Null value killed / lost |
|---|---|---|---|---|---|---|
| `341049a39` null-pass tip, before main was merged in | 15 | 4.1 min (none in 3 games) | 7.9 min | 1.9 | 16 | 0.73 |
| `e7a333de3` the merge of main (fray-ai, saveUp, ladder deal, generator, D-series) | 7 | 3.0 min (every game) | 5.5 min | 3.6 | 39 | 0.50 |
| `f67e2139a` (this branch), round 2 baseline | 9 | 3.0 | 5.5 | 3.6 | 36 | 0.52 |
| C: `f67e2139a` with 076c97264's plan edit undone (no `Build Tech Center` in wave `savesFor`, no `saveUp` flags), pack rebuilt | **17** | 4.1 (none in 3) | 6.8 | 1.8 | 19 | 0.71 |
| F: `f67e2139a` with only `Build Tech Center` taken out of the wave `savesFor` (both `saveUp` flags kept), pack rebuilt | **15** | 3.0 (none in 1) | 5.5 | 3.4 | 29 | 0.70 |
| D: `f67e2139a` with the stray-hacker recall (`c836b4806`, the only behaviour change from `d4d97e079` to `341049a39`) undone | 9 | 3.0 | 5.5 | 3.6 | 36 | 0.52 |
| E: `f67e2139a` with machine-infantry sniper armour 200 to 80 (cover 120 to 48), pack rebuilt | 14 | 3.0 | 5.5 | 3.3 | 31 | 0.64 |

Ruled out with evidence:
- **Map generator:** every map in the A and B cells has the same `logicHash`. `match.ts` pins balance maps to generator 1.9.0.
- **Needle, Dart and Null armour data:** between `d4d97e079` and this tree no Argent unit or weapon changed (only the Mantis gained a kind), and no Null infantry armour changed. The only armour change is a new `particleBeam` column, 0 against infantry.
- **The null-pass tune surviving the merge:** the Null objects, weapons, upgrades and plan are the same on both sides of `e7a333de3`, except the Auger and Writ locomotors and one Blackout script line.
- **The stray-hacker recall:** D reads 9 of 36, the same as the baseline.
- **The seed-dealt card ladder (`b4ec0ab41`):** not probed. In the current cell Null is dealt only ladders 1 and 2, and wins split evenly between them. This makes the cell blind to ladder 0, but it does not explain the drop.

**Mechanism.** With the wave gate, Argent stops sending waves after escalation 8 whenever it has more than 2,100 credits and no Ops Center. Null is an early-pressure faction, and it now attacks into Argent's massed army and Interceptors at home. The army that comes out later has twice the Needles.

Each Needle shot does 162 × 200% = 324 to machine infantry and pierces 3 in a line. It kills a Stalker (145 hp), Ripper (80) or Spindle (90) in one hit. That is why round 2's hp step (Stalker 165) moved one game: any hp under 324 changes nothing.

F shows the wave hold is most of the effect. The Ops Center timing and the Needle count are unchanged, yet the trade goes from 0.52 to 0.70 and the wins from 9 to 15. C (the whole plan edit undone) adds the later Ops Center and reads 17.

Noise: at n = 36 one reading has a standard deviation of about 3 wins. Under the baseline rate (25%), 15 or more wins has p ≈ 0.04 and 17 or more has p ≈ 0.006, so C is firm and F and E are strong leads, not proof.

### Recommended fix

1. **Code fix (the cause): take `"Build Tech Center"` out of the `savesFor` of the Argent wave teams in `tools/content/ai/build-orders/argent.json` (12 entries, the generals' overrides included), then run `npm run content -- build`.** Keep `saveUp: true` on `Build Tech Center` and `Logistics AI`, so `076c97264`'s aim survives: in F Argent still has its Ops Center at a median of 3.0 min and builds one in 35 of 36 games. Probe F reads 15 of 36 (42%), inside the 40 to 60% band. The patch is `logs/arch-probes/F-wave-hold-removed.patch` in this worktree. Because the change touches the Argent AI, gate all three Argent pairings (Argent v Kiln and Argent v Fray move too), plus the Null pairings, on kamino before landing. Also re-run the seeds 80 to 85 check that `076c97264` was written for.
2. **If the gate reads Null v Argent under 40% after step 1, add the Null-only armour step:** `machineInfantry` sniper 200 to 80 and `machineInfantryCover` 120 to 48 (`tools/content/archetypes/armors.json`). Only Null units wear these armours, and only the Needle and the Spindle fire `sniper`. So this changes Needle against Null and the Spindle in the Null mirror, and nothing in Kiln or Fray. 80 is the highest value under which an elite Needle (+10%) no longer kills a Stalker in one shot (162 × 1.1 × 0.8 = 143 < 145). Alone it read 14 of 36 (0.64 value trade). It was not measured together with step 1, so measure the combination before keeping both.
3. Do not raise Null hp or move rank thresholds for this matchup. Under 324 damage, hp does not change the one-shot. Ranks were measured flat in round 2.

Probe outputs (`matches.json`, `report.md` for each), the three patches and the analysis scripts (`mech.mjs`, `units.mjs`, `jdiff.mjs`, `aicnf.mjs`) are in `logs/arch-probes/` in this worktree, which git ignores. Command for every cell: `npm run balance -- --pairings NullDirective-Argent --mapseeds 1,2,3,4,5,6 --mapsize S --seeds 3 --starts both --jobs 1 --no-check --out <dir>`, two cells at a time.
