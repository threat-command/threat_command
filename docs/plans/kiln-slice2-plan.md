# Kiln balance, slice 2 plan (track/kiln-slice2)

Done when: on the balance gate set (`--gate`, 768 games) every Kiln cross pairing is inside 40-60% and unfinished games are at most 3% (Wilson upper bound under 8%). Owner's brief: prefer AI-fault fixes over stats where the data supports them.

Status: ready to implement fixes 1 and 2. Fixes 3 and 4 are conditional and need solar.io's sign-off. Base: main `d13c2d0de`.

## 1. Two corrections to the record

1. **Kiln v Null Directive never was 62%.** The report's pairing row lists A (the side first alphabetically, here Kiln) and B. On `fdc336f3a`, `0aa6c16a3`, `47fa3b37c` and `2c9a2a1a2` the row is the same: Kiln 35, Null Directive 58, 3 draws, 23 timeouts, "A win rate 37.6%". The 2026-12-20 decisions entry read B's 58 of 93 as Kiln's. The cell was about 38% the whole time.
2. **`b8d0e06c4` (arid biome) is cleared without a run.** Balance maps are generated with biome `u2050.temperate` at generator 1.9.0 (`packages/mapkit/cli/balance/match.ts:99`). The arid change only adds a `share` field that temperate does not have. The existing runs on either side of it (`0aa6c16a3` before, `47fa3b37c` after) give the same Kiln v Null Directive outcome game by game. The diagnostic run the brief allowed was not needed.

The actual drop came later. The Kiln win rate in that cell by run (96 games each, Kiln's wins):

| run | what changed | Kiln v ND | timeouts |
|---|---|---|---|
| `fdc336f3a` … `2c9a2a1a2` | slice-1 base | 37.6 | 23 |
| `9676ee832` (main) | hacking roster (ND power bound), river, ZH fixes; no slice 1 | 31.6 | 16 |
| `7dffc1709` | idle-army waves (`recruitIdle`) | **19.8** | 5 |
| `3f378db0e` | idle-army waves + slice 1 | 19.8 | 7 |

The minute-by-minute army ratio for `9676ee832` and `7dffc1709` is the same up to minute 12, which is when `recruitIdle` starts (escalation 72). Of the 96 games, 13 changed result: 12 moved toward Null Directive and 1 toward Kiln. Before this fix, Null Directive's idle army stood at home after minute 12. That idle army included its War Factory output (see 2.1). It now attacks, and the games Kiln used to survive or win on the timeout became Null Directive wins.

## 2. Why Kiln loses, per matchup

Sources:
- Gate run `3f378db0e` (read from the run's `matches.json` on the gate host).
- Earlier runs `fdc336f3a`, `9676ee832` and `7dffc1709`.
- Two probes on `d13c2d0de`, run on hoth:
  - a damage and position probe (`/tmp/yx-lanes/kiln2/tools/probe-nd.ts`) over 32 Kiln v Null Directive games (map seeds 1-8, both starts, sim seeds 1-2; Kiln won 8, matching the gate's 19.8%) and 16 games each against Argent and Fray (map seeds 1-8, both starts, sim seed 1);
  - an objective-holding probe (`tools/probe-obj.ts`) over 16 games per pairing.
- The aggregators are `tools/agg-nd.py`, `agg-obj.py` and `kvnd.py`. Their outputs are in `/tmp/yx-lanes/kiln2/`.

### 2.1 Common to every matchup: Kiln's War Factory group is worth about a third of anyone else's

The neutral War Factory sends its holder a group every 60 s (`tools/content/objectives.json`):

| faction | group | real value |
|---|---|---|
| Argent | 2 Warden + Dart | $885 |
| Fray | 4 Partisan + Razor | $845 |
| Null Directive | 4 Stalker + 2 Ripper | $850 |
| Kiln | 3 Levy | **$300** |

A $200 Drill Yard order trains two Levies, so a Levy is worth $100. Kiln's group originally had a Hark. The Hark was dropped because its model does not fit through the factory door (`docs/plans/2050-objectives-build.md`, table row `u2050.obj.WarFactory`), and nothing replaced its value.

Kiln and Null Directive hold the factories for the same share of a game:

| | Kiln | Null Directive |
|---|---|---|
| groups per game | 15.1 | 14.7 |
| real value | $4.5k | $12.5k |

That is a free-army gap of about $8k a game, roughly three minutes of Kiln's unit spend.

Units that came from the factory kill:

| matchup | opponent's factory units kill (per game, share of the opponent's kills) | Kiln's factory units kill (per game) |
|---|---|---|
| v Argent | 13.2k, 23% | 1.8k |
| v Null Directive | 4.2k, 7% | 1.0k |
| v Fray | 3.4k, 9% | 0.7k |

Kiln's figure is an upper bound: it also counts Conscription Levies.

`recruitIdle` (`7dffc1709`) now sends every faction's factory output on waves, so the gap now decides games.

### 2.2 Kiln v Null Directive (19.8%), the worst cell

**The trade, not the volume.** Kiln outspends Null Directive on units: $2,812 a minute against $2,459. The army ratio is 0.83 to 0.96 until minute 10, then falls to about 0.65. Even so, Kiln kills $30.8k a game and loses $66.9k, while Null Directive kills $56.9k and loses $40.9k. Null Directive banks $5-7k from minute 12, so its later lead comes from the trade, not from spending.

**The Spindle's High Draw mode does a quarter of the damage Kiln takes.** In the probe, Kiln takes 41.8k damage a game. The Spindle's armour-piercing shot is 26% of it: 15.9% to units and 9.8% to structures. That shot is the High Draw weapon: 40 damage at range 322, pressed by `doctrine/highDraw.ts` whenever there is spare power. The Spindle's plain sniper shot is only 4%. The rest comes from:
- Mandate: 30% (armour-piercing rockets plus its gun);
- Writ: 12%;
- the Null Directive-held Misfire Cannon: 7%.

Range 322 outreaches every direct-fire weapon Kiln has:

| Kiln weapon | range |
|---|---|
| Ram | 140 |
| Blockhouse | 225 |
| Pyre | 380 (the only one longer) |

That is why the Spindle is the top Null Directive unit in matches, at 2.17 value killed per cost, but loses 81% of the unit duels: the duel run did not press High Draw.

**Kiln shoots the fodder.** 33.5% of Kiln's damage goes into Stalkers ($150, mostly from the factory and Wave Infantry). 14% goes to the Mandate and 8% to the Spindles that do the killing. Only about 12% reaches Null Directive structures.

**Kiln's army mix is wrong for this enemy.** Null Directive's army is half machine infantry (Stalker, Ripper, Spindle, Packet) and half heavy (Mandate, Writ, Phalanx). The Ram is the Kiln unit built most often, 15 a game. It deals armour-piercing damage, which does 30% against machine infantry, and returns 0.56 value killed per cost. The Pyre (explosion, 130% against machine infantry, range 380) returns 1.49 and the Flint (flame, 160%, airborne) 1.08, but Kiln builds only 2.9 Pyres and 4.4 Flints a game. Ember, Vesper, Brand and Thresher return 0.47-0.60.

**Where the value dies.** 40% of Kiln's unit losses are at its own base and 40% at Null Directive's. Kiln keeps $6-8k at home and sends $0.5-1.2k at a time into Null Directive's base, where it dies. 59% of Null Directive's losses are at Kiln's base: Kiln's defences work (Blockhouse 4.1 value killed per cost). The base falls after the army is dead. At the median structure loss, Kiln has $1,750 of army (90% at home) and Null Directive has $6,555 near Kiln's base. The killers are Mandate 117, Spindle 88, Writ 45 and Stalker 23 of 32 games' losses.

### 2.3 Kiln v Argent (24.0%)

Probe: 16 games, Kiln won 4.

**The War Factory Dart is the top killer.** Argent's Darts come almost entirely from the factory: 13.3 created a game, 0.5 built. In the probe they do 21.5% of the damage Kiln takes, split evenly between units and structures, and kill 61 of the 198 Kiln structures lost. They are the largest single killer, ahead of:
- Drone Cloud: 44;
- Comet: 34;
- Misfire Cannon: 16.

In the gate run, Argent's factory units kill $13.2k of Kiln a game, 23% of everything Argent kills.

**Kiln's army is home but does not stop the raids.** The army is mostly at home ($8-10k there from minutes 7 to 12). At the median structure loss, Kiln still has $3.3k of army, 98% of it at home, against $4.3k of Argent's near the base.

**Kiln trades worse overall:**

| | per game |
|---|---|
| Kiln kills | $35.4k |
| Kiln loses | $68.3k |
| Argent kills | $50.2k |
| Argent loses | $47.9k |

Factories are held evenly: 14.9 groups for Kiln and 14.3 for Argent. That means the factory gap is about $8k a game here too, and the Argent side of it is the Dart.

Slice 1's home flak (fixes A and A2) did not move this cell, because the Comet cannot be targeted until it drops its first bomb (solar.io's rule).

### 2.4 Kiln v Fray (32.3%)

Probe: 16 games, Kiln won 6.

**Fray raids early and wins the objectives.** Fray is faster to every objective:

| objective | Fray's share of game time | Kiln's share |
|---|---|---|
| War Factory | 0.41 | 0.30 |
| Misfire Cannon | 0.45 | 0.21 |
| Drone Tower | 0.28 | 0.11 |

The likely reason is capture speed. Fray's Partisan captures with a 6 s ability; Kiln's Levy has to hold for 30 s (10 s on the cannon and the tower). That rule is the merge owner's ruling of 2026-12-12, which solar.io can overrule.

**The Rattler does the damage.** Its explosion damage is 35% of what Kiln takes, split between units and structures. Kiln loses 8 structures a game, with the median at 8.5 minutes. By then Kiln's army is down to $1.2k, against $5.7k of Fray's near the base. Fray keeps $1.5-2.9k at Kiln's base from minute 4.

**The trade:** Kiln deals 18.3k damage a game and takes 24.6k. In value the gate run is even (Kiln kills $36.5k, Fray $34.3k), but Fray turns its tempo into structure kills:
- Fray attacks in 46 waves a game, Kiln in 23.5;
- Fray's first wave is at 1:22, Kiln's at 3:10.

The factory gap is smaller here: 11.3 Fray groups ($9.5k) against 8.2 Kiln groups ($2.5k).

### 2.5 Unfinished games (3.9%, 30 of 768)

21 of the 30 involve Kiln:

| pairing | timeouts |
|---|---|
| Kiln mirror | 6 |
| Kiln v Null Directive | 7 |
| Kiln v Fray | 5 |
| Kiln v Argent | 3 |

The Null Directive mirror has 5 more; those come from Null Directive's late brown-out stall (2026-12-20 decisions). Map gen-S-1 holds 5 of the 7 Kiln v Null Directive timeouts and 3 of the 6 Kiln mirror ones. In those games both sides are still sending waves at 29:xx and Kiln has 10-11 counting structures standing. That is the "wave dies to the defenders and the builder repairs" pattern of 2026-11-25. Its fix that shoots builders first was rejected for a 14-point balance cost.

## 3. Fixes, in order

Containment and test rules are those of `kiln-balance-plan.md` §2. If the content build changes the compiled `skirmishAi.json` entries for Argent, Fray or Null Directive, the coder must explain why. Each fix is its own commit and measurement, with at most two variants.

### Fix 1. Kiln's War Factory group at value parity (content; every Kiln pairing)

- **Files:**
  - `tools/content/objectives.json`, the Kiln row, rebuilt with `npm run content -- build`;
  - the factory row in `docs/plans/2050-objectives-build.md`;
  - re-recorded u2050 hashes and test saves where a Kiln holder spawns.
- **Target:** $800-900 real value, using only units that fit through the factory door (infantry). One example is 4 Levy + 1 Breaker ($800). Breakers carry armour-piercing damage against the Mandate, Writ and Dart.
- **Expected signal:**
  - Kiln's factory units kill at least $3k a game against Null Directive (from about $1k);
  - Kiln's army ratio from minute 12 rises by at least 0.1;
  - Kiln v Null Directive rises 5 points or more;
  - Kiln v Argent and v Fray do not fall.
- **Measure:** `scripts/gate-remote.sh <sha> balance -- --gate --pairings Argent-Kiln,Fray-Kiln,Kiln-NullDirective,Kiln-Kiln`, then `npm run balance -- compare <base> <candidate>`. Read the factory spawn value with the created-versus-ordered count used in this plan, or with `tools/probe-obj.ts`.
- **Sign-off:** the owner can make this call; it restores value the group lost for an art reason. Name it to solar.io in the merge note, because it changes a faction's objective reward.

### Fix 2. A Null Directive-matchup army for Kiln (AI, `kiln.json` only)

- **What:** use the same pattern as fix B against Fray. Gate the teams with `requiresEnemy` on a Null Directive marker that lasts while Null Directive lives, such as a Reactor:
  - a Pyre wave of 2-3 at priority 8;
  - a second Flint team;
  - Wave Armor (Ram) kept as it is, because it is the answer to the Mandate and the Writ;
  - nothing else removed in the first variant.
- **Expected signal, against Null Directive:**
  - Kiln builds at least 5 Pyres a game (from 2.9);
  - the Pyre and Flint share of Kiln's damage rises from 24% to at least 35%;
  - Kiln's value killed per value lost rises from 0.46 to at least 0.65;
  - Kiln v Null Directive rises another 5 points or more.
- **Containment check:** Argent-Kiln and Fray-Kiln games must be identical game by game to fix 1's run. The teams cannot form without a Null Directive enemy, so any difference is a leak.
- **Measure:** the same command, on fix 2's SHA against fix 1's.
- **Sign-off:** none needed. It is a per-matchup team, not the `composition` doctrine, so D2 stands.

### Fix 3. The Spindle's High Draw reach (stat; needs solar.io)

Only if Kiln v Null Directive is still under 40 after fixes 1 and 2.

Range 322 outreaches every Kiln direct-fire weapon, and High Draw does 26% of the damage Kiln takes. solar.io has to choose between two options:
- **(a) A Null Directive stat:** High Draw range 322 down to about 260, or its armour-piercing damage 40 down to about 32. Null Directive is already under 50 against Argent (39.6) and Fray (43.7), so this moves those pairings too.
- **(b) A Kiln stat:** for example, Blockhouse range 225 up to 330 so the base outreaches it.

Bring the fix 1 and fix 2 run directories to solar.io. Do not try a blind variant.

### Fix 4. Argent's factory Dart and the Levy claim time (objective rules for other factions; needs solar.io)

Only if Argent v Kiln is still above 60 after fix 1.

Even after fix 1, Argent's group keeps a Dart, the best raider in the table. Argent's factory units kill 21-27% of Argent's value in every matchup:
- v Kiln: $13.2k a game;
- v Null Directive: $12.2k a game.

Argent is 61.1% overall. One option for solar.io is to replace the Dart with a third Warden (group $750). It is an Argent content change, so it moves Argent v Null Directive and Argent v Fray too.

The matching item for Fray v Kiln is the Levy's 30 s claim against the 6 s capture of the other factions, if Fray v Kiln is still above 60 after fix 1. That is the 2026-12-12 claim-time ruling.

Bring both to solar.io with the post-fix-1 numbers.

### Unfinished games

There is no separate fix first. Fixes 1 and 2 change game length, so re-read the timeouts after each one. If the total is still over 3% on the final gate, probe the gen-S-1 timeouts (`probe-nd.ts`, map 1, all six seeds) before changing anything. The Null Directive mirror's 5 stalls are Null Directive's power gate (`minExcessPower` with 14 reactors browned out). That belongs to the Null Directive owner or solar.io, not to this track.

## 4. Measurement

- **Baseline once, on the track tip before fix 1:** `scripts/gate-remote.sh <sha> balance -- --gate --pairings Argent-Kiln,Fray-Kiln,Kiln-NullDirective,Kiln-Kiln` (336 games). If the Kiln rows match `3f378db0e` game by game, the 768-game `3f378db0e` run stands as the all-pairings baseline. The campaign merge since then is meant to be neutral for skirmish.
- **Each fix:** run the same subset, then `npm run balance -- compare`. Read:
  - win rates;
  - value killed and lost per side;
  - the factory spawn value;
  - the damage shares from `probe-nd.ts`, 16-32 games on hoth through `~/.buzz/tools/longjob` if the run is long.

  Local 72-game runs are smoke tests only.
- **Final:**
  1. `scripts/gate-remote.sh <sha> balance -- --gate` (768 games);
  2. one `--generals all --pairings Argent-Kiln,Fray-Kiln,Kiln-NullDirective` check;
  3. `scripts/gate-remote.sh HEAD frozen` plus `npm test` on hoth to land.

  Record the numbers and SHAs in `docs/decisions.md`, and correct the "62.4%" misreading in the 2026-12-20 entries there.

## 5. Stop and report to solar.io

Stop and report to solar.io with the run directories if any of these happens:
- after fixes 1 and 2, any Kiln pairing is below 35%;
- a fix moves a pairing without Kiln by more than its noise (about ±10 points at 96 games);
- two variants of the same fix fail;
- unfinished games need a Null Directive change.
