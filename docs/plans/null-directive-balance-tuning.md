# Null Directive: balance tuning (WP10, after the pass)

solar.io (2026-11-02): "Then complete the null directive and balance the factions." This plan replaces the numbers of f2704c3ca, which passed the gate by setting the new mechanics to almost zero. Every mechanic stays recognizably what `docs/skins/2050/null-directive.md` says. Only the Null Directive's own numbers and AI plan change. The target at Normal is 40-60% for every cross-faction pairing, and the hard gate is 15-85%.

Status: ready to implement. Effect sizes below are estimates (see 3) and the kamino runs decide.

## 1. Diagnosis

Data: gate runs on 904dc1ba2 (main) and 295eb8ad4 (the pass), Normal, 96 games per pairing. The figures are means per ND side per game, read from `matches.json`. In each pair the main figure comes first and the pass figure second.

| v ND | opp win % | game length (min) | ND units lost | ND value lost | opp value killed | ND value killed |
|---|---|---|---|---|---|---|
| Fray | 25.0 → 3.1 | 14.8 → 11.5 | 79 → 54 | 26.4k → 19.9k | 19.3k → 11.7k | 28.7k → 30.5k |
| Kiln | 56.4 → 19.8 | 22.6 → 16.2 | 205 → 102 | 62.8k → 34.5k | 51.6k → 25.6k | 52.8k → 49.1k |
| Argent | 64.2 → 34.4 | 16.7 → 13.2 | 138 → 94 | 47.9k → 35.5k | 39.5k → 25.4k | 28.7k → 32.3k |

1. **The pass made ND harder to kill. It did not make ND deadlier.** ND's value killed per game is flat. The value the opponent kills fell 35-50%, and ND's value killed per value lost rose from 0.81 to 1.26. Army value at minute 8 tells the same story: ND's army stayed at 12-13k, while Fray's fell from 6.0k to 4.3k, Kiln's from 11.9k to 9.3k and Argent's from 14.1k to 10.5k.
2. **The Mandate is the army.** It makes 39-48% of ND's value killed, up from 35-39%. Against Kiln its share rose from 34.6% to 47.7%. That is Overdraw, which doubles the rocket rate against vehicles and aircraft, and the opponents' armies are vehicles: Rattler, Ram, Sabre, Dart. The AI pressed Overdraw 23-34 times per game. The Mandate's deaths per object fell from 0.87 to 0.78.
3. **The tier gate does not gate.** Escalation Protocol costs $1,500, takes 30 s, needs no building, and the AI buys it at escalation 8 (1:20). The first Mandate arrives at 2.5-2.7 min, before ND's own Stalker (3.5). The other factions' tier-2 units arrive much later: Kiln's ForgeWorks ($2,100 plus a prerequisite) stands at 3.8 and the Anvil comes at 12.2; Argent's OpsCenter ($2,000) stands at 4.6. This was already true on main and is why Fray was at 25% there. Within the runs, an early Mandate wins more: on main against Fray, ND won 83% / 67% / 56% when its first Mandate came at ≤2.5 / 2.5-3.5 / >3.5 min, and in the pass against Argent 81% / 58%.
4. **The Writ removes the opponent's best answer.** Defences were the top Mandate killers on main (Blockhouse 3.6 Mandates per game, FlakNest 1.0). The Writ shells them from 460, arrives at about 5 min, and makes 12-13% of ND's value killed. Taking the Writ out of the plan was the largest single ablation (Fray 3.1% → 10.4%).
5. **The other ablations against Fray, one lever reverted each:** Fabricator +25% (→ 7.3%), Auger (→ 6.3%), Pounce (→ 6.3%), Mite tap (→ 5.2%). Reverting all five gave Fray 22.1% and Kiln 42.6%. The leftover changes (Overdraw, saws, Mark, locomotors) cost Kiln about 14 points and Fray about 3.
6. **Not levers.** Audit Mark fires 1.2-1.6 times per game, so it stays at 25%. ND's higher supply per minute (3,740) comes from shorter games, not a richer economy.
7. **The levers act unevenly.** Fray needs the most help and Argent the least. The changes that hit Fray hardest are the early Mandate, the Writ, Pounce, the saws and the Mite slow (Fray has no grid, so the slow is the whole Tap against it). The ones that hit Argent most are Overdraw (aircraft), the Auger (12.6% of value killed against Argent) and the Fabricator. In the coder's mild mixes, the Writ moved Fray +0.32 and Argent only +0.09.

## 2. Primary set (P1)

"Old" is the value at 295eb8ad4. Revert f2704c3ca's numbers first, including taking the Writ off `notBuilt`. Keep the ability text keys in step across `assignments.json`, `null-directive.json`/`.md` and `abilities.json` `kind`, as f2704c3ca did. Then run `npm run content -- build`.

| # | Lever | File and field | Old → new | Why / what the mechanic still does |
|---|---|---|---|---|
| 1 | Tier gate | `assignments.json` `null-directive.upgrades["Escalation Protocol"].cost` | `{money 1500}` (30 s default) → `{money 2000, buildTimeSec 45}` | Same price as the other factions' tech buildings. Still an upgrade, not a building |
| 1b | Tier gate, AI | `ai/build-orders/null-directive.json` `upgrades[Escalation Protocol]` | `afterEscalation 8, creditsAtLeast 2000` → `18, 2500` | First Mandate moves from about 2.6 to about 4.0 min |
| 2 | Fabricator | `tuning.json` `fabricator.productionRate` | 1.25 → 1.15 | Still the fastest factory in the game |
| 3 | Writ cost | `docs/skins/2050/null-directive.json` writ `cost`; `tuning.json` add `writ.buildTimeSec` | 1350 → 1500; 12 → 16 | Stays in the AI plan |
| 3b | Writ fire rate | `archetypes/weapons.json` `siegeShell.delayMs` | 7000 → 9000 | Range 460 and minimum range 150 kept, so it still outranges defences |
| 3c | Writ, AI | build order, team `Wave Siege` | add `afterEscalation: 42` (7:00) | It sieges in the mid game, not at 5 min |
| 4 | Overdraw | `abilities.json` `overdraw` `extraDraw`; `weapons.json` `mandateOverdrawRockets.delayMs` | 4 → 6; 750 → 1000 | 1.5× the rocket rate at a higher power price. The AI presses it only when it has 6 spare power (`doctrine/highDraw.ts`), which is the power trade-off the faction is built on |
| 5 | Pounce | `abilities.json` `pounce.power.reloadMs` | 10000 → 25000 | Range 120 kept. One leap per engagement instead of 2-3 |
| 5b | Saws | `weapons.json` `sawCutters.damage` | 6 → 3 | Per Ripper ($125): 8.6 dps against vehicles, down from 17. For comparison the Mandate's rockets do 27 dps for $1,615 |
| 6 | Mite Tap | `assignments.json` mite Tap `with.slowPercent` | 25 → 10 | `idleDraw` 2 kept, so a Tap still drains a grid and slows the building |
| 7 | Auger | `components.json` `frontShield.percent`; `drillFeed.supply` | 40 → 25; 2 → 1 | Still shrugs off a quarter of frontal fire, still feeds power while drilling |
| - | Audit Mark, Lattice, Spindle, Mandate base stats, locomotors | | unchanged | Not where the pass's strength came from (1.5, 1.6) |

## 3. Expected effect

The estimates are in logit units, from the opponent's side. On that scale +1 moves 3% to 8%, 20% to 40%, or 34% to 58%. They are scaled from the coder's ablations, the timing gradients in 1.3 and each lever's share of value killed. Each one is uncertain by about ±0.35, which is the noise of a 96-game cell.

| Lever | Fray | Kiln | Argent |
|---|---|---|---|
| 1 Tier gate | +0.7 | +0.2 | +0.4 |
| 2 Fabricator (40% of the bonus back) | +0.35 | +0.15 | +0.15 |
| 3 Writ (later, slower, about 45% less output) | +0.5 | +0.2 | +0.05 |
| 4 Overdraw | +0.1 | +0.35 | +0.2 |
| 5 Pounce and saws | +0.5 | +0.15 | +0.05 |
| 6 Mite slow | +0.3 | +0.05 | +0.05 |
| 7 Auger | +0.35 | 0 | +0.15 |
| **Sum → win rate** | +2.8 → **about 35%** (25% if the levers overlap as the ablations did) | +1.1 → **about 43%** | +1.05 → **about 60%** |

Expected outcome: all three pairings inside the hard gate. Kiln lands on target. Fray most likely lands under 40% and Argent near 60%, because Fray started under target even on main.

## 4. Fallbacks (choose by P1's result)

- **F1, ND still too strong** (Fray under 30% or Kiln under 40%):
  - If Argent ≤ 58%, move the broad levers. Escalation Protocol `afterEscalation` 18 → 24 and $2,000 → $2,300. Mandate `tuning.json` `buildTimeSec` 9 → 11. Expected about +0.4 / +0.3 / +0.3.
  - If Argent > 58%, use only the levers that hit Fray hard and Argent little. `Wave Siege` `afterEscalation` 42 → 54 and `siegeShell.delayMs` 9000 → 11000. Pounce reload 25 → 40 s. Expected about +0.5 / +0.2 / +0.05.
- **F2, ND now too weak** (Argent or Kiln over 60% with Fray at 35% or more): give back the levers that matter most against Argent and Kiln. `mandateOverdrawRockets.delayMs` 1000 → 850, keeping `extraDraw` at 6. `frontShield.percent` 25 → 35. `productionRate` 1.15 → 1.2. Expected about −0.15 / −0.35 / −0.35.
- **Stop rule:** after P1 plus two fallback rounds, if Fray is still under 40%, report to solar.io. Getting Fray over 40% would then need Fray's numbers changed (the other balance track) or a lower target for this pairing, rather than flattening ND's mechanics again.

## 5. Measurement plan (kamino, `scripts/gate-remote.sh`; nothing heavy on hoth)

0. **Floor:** read the ND rows of `balance-f2704c3ca-20261217-144535-86412` once it runs (it is queued behind the full runs). If Fray is still under 30% even with the mechanics zeroed, that confirms the tier gate is the root cause.
1. **Before the kamino run (hoth, cheap):** `npm run content -- build` and the targeted tests whose pins move: `nullOverdrawPounce`, `nullWrit`, `nullWritAi`, `phalanxAuger.scenario`, the `auger-drill` scenario, `powerUpkeep.scenario`, `abilities`. Optionally run `npm run balance -- duels --units Mandate,Writ,Ripper,Rattler,Ram,Sabre --seeds 2 --jobs 3`: about 15 s, a check that the numbers were built (duels do not use abilities).
2. **Commit P1, then run only the ND pairings:** `scripts/gate-remote.sh <P1 sha> balance -- --gate --pairings Argent-NullDirective,Kiln-NullDirective,Fray-NullDirective`. That is 288 games and about 14 min; `--pairings` overrides `--gate`'s full set (`cli/balance/plan.ts`).
3. **Check that each lever acted.** Compare the pass with P1 in `matches.json`:
   - first Mandate (`built.firstAt` / 1800): about 4 min
   - first Writ: about 7.5 min
   - Pounce per game: about 25 → 10
   - Overdraw presses fall
   - ND units lost per game back near main (Fray about 70, Kiln about 170, Argent about 120)
   - game length back to 14-20 min

   If a number did not move, the lever did not land. Fix that before reading the win rates.
4. **Choose:** all three pairings at 40-60% → step 5. Otherwise apply F1 or F2 and repeat step 2 (one round is about 14 min).
5. **Confirm:** `scripts/gate-remote.sh <sha> balance` (full `--gate`, 768 games, about 36 min, through longjob). Then `npm run balance -- compare logs/gate-<904dc1ba2 run>/out/balance logs/gate-<sha run>/out/balance --release-check`. The ND mirror and the non-ND pairings should come out unchanged.
