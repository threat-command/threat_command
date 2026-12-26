# Kiln balance plan (track/kiln-balance, item gc611)

Done when: on the balance gate set every cross pairing is inside 40-60% and unfinished games are at most 3%. Owner's brief: prefer AI-fault fixes over stat changes, and record the numbers in `docs/decisions.md`.

Status: ready to implement, fixes A and B first. This replaces the build-order tuning of the first pass (`docs/decisions.md`, 2026-12-19 "Kiln strength, first pass").

## 1. What the data says

Sources: the first-pass runs (`/tmp/yx-lanes/kiln/{base,e1,e2,e3}`, `matches.json` read directly), a unit duel run on dba606497 (`npm run balance -- duels --seeds 2`, `/tmp/yx-lanes/kiln/arch/duels`), and a probe of 32 Argent and Fray games that logs each lost Kiln structure with the Kiln army's position at that moment (`/tmp/yx-lanes/kiln/arch/tools/probe-base.ts`, output `arch/base-losses.jsonl`).

1. **Kiln's units are not weak.** In equal-value duels Kiln wins 57% against Argent, 48% against Fray and 61% against Null Directive. There is no case for a stat change yet.
2. **Kiln is not short of army.** Median Kiln army as a fraction of the enemy's, minutes 2 to 5: against Argent 0.58, 1.00, 1.49, 1.46; against Fray 0.95, 1.20, 1.06, 0.87; against Null Directive 1.00, 1.08, 0.90, 1.05. The early bank ($6,600 at minute 1) is gone by minute 4. First-pass finding 1, the slow opening, is real but is not what loses games. That is why tries 1 to 3 did not help.
3. **The army is not away when the base falls.** First-pass finding 3 does not hold. Against Fray, at the median Kiln structure loss Kiln has $935 of army left, 97% of it at home, and Fray has $6,360 near the base: the army is already dead. Against Argent, Kiln has $7,600 of army, 86% of it at home, when its structures die.
4. **Against Argent, what kills the base is the air.** The Comet causes 40% of Kiln's structure losses and Argent's Drone Cloud causes 20%. The Comet also accounts for 14% of all Kiln value lost. Across all four first-pass runs, Kiln dealt about 3,000 damage to Comets and killed one. Kiln does have anti-air: the Thresher's flak does about 39 dps against aircraft armour, close to the Lumen's 47. But every other faction's plan has a `requiresEnemyAir` team, and Argent also keeps a stay-home AA guard; `kiln.json` has neither. Kiln's Threshers leave on waves. The Rotary Turret does only 12.5 dps against air, which is why try 3's turrets did not help.
5. **Against Fray, Kiln builds too little army.** Kiln spends $2,510 a minute on units and Fray spends $3,744. Kiln spends $1,043 a minute on structures and Fray spends $734: furnaces, Forge Works, Rotary Turrets and the Airstrip. Its income is 9% lower (Haulers lost to Rattlers and Nomads). The army ratio falls to 0.66-0.75 at minutes 6-7, and the game ends at 9-11 minutes. Kiln's air units (8% of its unit spend) cause Fray to build Hails, which take 14% of Kiln's value. The unit trade itself is even ($27.1k lost against $28.7k), so the problem is volume.
6. **Composition must depend on the matchup.** The Ram loses to every infantry unit and beats Rattler, Magpie, Dart, Needle and Sabre. The Pyre beats almost every Argent and Null Directive unit and loses to Rattler and Magpie. Try 2 (fewer Rams, more Pyres everywhere) made the mix worse against Fray's Rattlers. The Fray build order already shows the per-matchup pattern (`requiresEnemy` on the Null Directive `core`, FI-8 L2).
7. **The measurements were too small to judge the tries.** At 24 games a pairing, the 95% interval is about ±17 points, so "79 → 79" cannot rule out a 10-point move. In addition, one $200 Drill Yard order trains two Levies, but the report values each Levy at $200. That overstates Kiln's army and value-lost figures, and it tilts timeout verdicts, which are decided on value killed.
8. **Kiln v Null Directive unfinished games:** 9 of 24 hit the 30-minute limit. Both sides are in the attrition state recorded on 2026-11-25 (Null Directive is weak against structures, and builders repair). Win rate is 45.5%, inside the band.

## 2. Are the untried leads generic code?

| Lead | Where | Generic? | Verdict |
|---|---|---|---|
| Second Rigger | `aiplayer/economy.ts` `findDozer`/`queueDozer`, `base/index.ts` `replaceLostBuilder`: a dozer is queued only when the player has none | Yes. Argent (one Mason) and Null Directive (one Assembler) run the same path; Fray's Tinkers are gatherer-builders | Don't do it. Finding 2 shows the opening is not the loss, and a generic change would move Argent and Null Directive. If it is ever needed, use a per-plan opt-in field compiled into Kiln's plan only, so other factions' compiled plans don't change |
| Keep the army home / recall | No such rule exists. `doctrine/support.ts` only garrisons idle infantry; `doctrine/recallUnits.ts` is Argent's power | A new rule would be generic | Don't do it. Finding 3 shows the army is home or dead when the base falls |
| `composition` doctrine | `doctrine/composition.ts`, off for every faction (D2: it narrows the roster) | Per-plan switch, so it can be limited to Kiln | Fallback only, and it needs solar.io's call because it reverses D2 |
| Tech-structure hold | `base/index.ts` `saveForTechStructure`, used only by `saveUp` steps | Shared code, triggered per plan | Kiln's only `saveUp` step is Forge Works. Change it in `kiln.json`, not in the code |

**Containment rule for every fix below:** change `tools/content/ai/build-orders/kiln.json` and run `npm run content -- build`. If a compiler field is added to `tools/content/build-ai.ts`, it must be optional. After the content build, the compiled `skirmishAi.json` entries for Argent, Fray and Null Directive must be byte-identical to before; check it with a diff. Expect Kiln u2050 hashes and test saves that include a Kiln player to change, and regenerate them as earlier merges did. New Standard teams are inherited by the Ironclad, Host and Firestorm overlays unless an overlay removes them.

## 3. Fixes, in order

Each fix is a separate commit with its own measurement. Each fix gets at most two variants (three-strikes rule).

**A. Home flak against enemy air (Argent v Kiln).** `kiln.json`:
- Add a stay-home, non-recruitable Thresher guard with `requiresEnemyAir`, modelled on Argent's `AA Guard`.
- Give the existing `Wave Guns` team a `requiresEnemyAir` instance, so the waves also carry flak.

Don't add more Rotary Turrets. Signals: Comet and Drone Cloud share of Kiln structure losses roughly halves; Argent v Kiln falls by 10 points or more; Fray v Kiln and Kiln v Null Directive don't move beyond noise (the team fires only against Argent's aircraft).

**B. A Fray-matchup plan (Fray v Kiln).** `kiln.json`, plus an optional `unlessEnemy`/`requiresEnemy` on `BuildOrderStep` in `build-ai.ts` if a step must be gated (teams already support both). Against Fray:
- No Flint or Bison waves, and no Airstrip, unless Fray flies.
- Forge Works later, or without `saveUp`.
- Spare power capped.
- Keep Ram, which counters Rattler, and give weight to Pyre and Thresher against Partisan and Barb.

Use a Fray marker that stays present while the Hideout is packed. Signals: Kiln's unit spend per minute at least 90% of Fray's; army ratio at minutes 5-8 at least 0.9; Fray v Kiln falls by 10 points or more; Argent v Kiln and Kiln v Null Directive unchanged.

**C. Unfinished games (after A and B; Kiln v Null Directive).** Re-read the endgame section first; A and B change game length. If Kiln v Null Directive still puts unfinished games over 3% of the full gate, the Kiln-only lever is `rearmAfterEscalation` and `mass.fallbackAfter` from 120 down to Null Directive's 72. That lets idle sent Kiln teams go again before minute 20. Watch the Kiln v Null Directive win rate: a broad re-arm took it to 24% on 2026-11-25. If it is still over 3%, stop and take it to solar.io. Null Directive's weak damage against structures is a pacing question that the 2026-11-25 entry already left with him, and Kiln alone may not be able to close it.

**D. Harness, optional, own commit.** Value a Levy at its order price divided by the Drill Yard quantity (the `costOf` the recorder is given in `packages/mapkit/cli/balance/record.ts`, and the minute probe's `army` sum in `match.ts`). This doesn't change the sim or any hash, but it changes timeout verdicts. Record the change in `docs/tools/balance.md`.

**Stat changes:** none planned. Consider one only if a pairing is still outside 40-60 after A to C, with home flak fielded and Kiln's unit spend at parity, and if the losing unit in that pairing loses at equal value in matches as well as in duels. If that happens, bring the numbers to solar.io first.

## 4. How to measure

- **Baseline, once, on the branch tip before A** (record the SHA): `scripts/gate-remote.sh <sha> balance -- --gate --pairings Argent-Kiln,Fray-Kiln,Kiln-NullDirective`. That is 288 games, 96 per pairing (about ±10 points), on kamino's heavy slot. Results go to `logs/gate-<run id>/balance/`.
- **Each fix:** commit, run the same command on its SHA, then `npm run balance -- compare <base run dir> <candidate run dir>`. Read the pairing table and the diagnostics from `matches.json`:
  - Kiln structure losses by killer (`recording.matrix`, `sides[].templates[].valueLost`)
  - unit and structure spend per minute
  - army ratio by minute (`sides[].minutes[].army`)

  Reuse `/tmp/yx-lanes/kiln/arch/tools/probe-base.ts` for the army position at each loss.
- **Local runs** (`npm run balance -- --pairings ... --mapseeds 1,2,3,4 --seeds 3`, 72 games) are only a smoke test for breakage. Never accept or reject a fix on them.
- **Final:** `scripts/gate-remote.sh <sha> balance -- --gate` (768 games, all pairings), since the done-when covers every cross pairing and the overall unfinished rate. Then one `--generals all --pairings Argent-Kiln,Fray-Kiln,Kiln-NullDirective` check, so the generals keep their K16 band.
- **Fray coordination:** `track/f14-fray-balance` is changing Fray at the same time. Measure on a base that has it, or re-baseline after it merges to main. A Fray v Kiln figure from a different Fray is not comparable.
- **Landing:** `scripts/gate-remote.sh HEAD frozen` green plus `npm test` on hoth. Record every number and the SHAs in `docs/decisions.md`.

## 5. Stop condition

- **Done:** the full gate shows all six cross pairings at 40-60% and unfinished at 3% or less, with a Wilson upper bound under 8%.
- **Stop and report to solar.io** with the run directories if any of these happens:
  - after A and B, Argent v Kiln or Fray v Kiln is still above 65% on its 96-game cell (the AI fixes moved less than 10 points);
  - a Kiln fix pushes Kiln v Null Directive under 40%;
  - unfinished games need a Null Directive change;
  - two variants of the same fix fail.

The next step then is a stat discussion, with these numbers, and not a fourth blind try.
