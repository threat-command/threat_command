# 2050 AI economy: root causes and fix order

Review step 5 (`docs/reviews/2026-11-11/HANDOFF.md`). Two tuning rounds failed to move the AI-against-AI gate (`docs/decisions.md`, 2026-11-11 "AI balance: the cause, two tuning rounds..."). This plan replaces further tuning with four named causes, measured on main `cbb42949`. Zero Hour does not change: every fix below is keyed on the `u2050.` template prefix or a `u2050.` faction, as `breaksWedges` already is (`packages/sim/src/move/locomotion.ts:152`).

## How it was measured

The harness set (`--mapseeds 1,2,3 --mapsize S --seeds 2`, normal, both starts, 96 games) reproduces the recorded baseline exactly (Fray v Kiln 83%, Fray v ND 100%, Argent v Fray 8%). A scratch probe replayed the same 96 games and sampled each AI once a minute: supply income, harvesters alive, money banked, excess power, army value, brown-out transitions and the AI's own supply bookkeeping. A second probe dumped the dock state of every harvester in stalled games. The probes live in the worktree's `.scratch/probe/` and are not committed; rerun them rather than look for them.

## Root causes

### C1. Kiln's ground harvesters gridlock at the dock, and nothing ever frees them

This is the whole of Kiln's income gap.

| Kiln cross-faction sides (36) | sides | supply per minute | win rate |
|---|---|---|---|
| income flowing | 24 | 2,683 | 58% |
| stalled (zero income in at least a quarter of the minutes it had a centre and harvesters) | 12 | 168 | 0% |

Flowing Kiln earns what Argent (2,707) and Null Directive (2,704) earn. In all 8 stalled games sampled, every Hauler (24 of 24) sat in the dock behaviour's `approach` phase, blocked by another Hauler. Some were heading to the warehouse and some to the Supply Yard, head-on in one lane. Four things combine:

- **The approach never gives up.** A blocked approach re-plans every `BLOCKED_REPATH_TICKS` for ever (`packages/sim/src/ai/dock/index.ts:87-92`). Only the later wait-in-line phase has a 30-second limit (`:24`, `:272`).
- **The AI's watchdog skips jammed trucks.** `queueSupplyTruck` re-docks only trucks that are not "ferrying" (`packages/sim/src/aiplayer/economy.ts:283`), and the `docking` state counts as ferrying (`packages/sim/src/supply/truck.ts:103`).
- **The 2050 unwedge rule does not cover this.** It asks idle allies to move (`locomotion.ts:354`). These blockers are not idle: they are docking too.
- **The trucks are big and the gap is small.** The Hauler is the largest ground harvester (36 by 16 against the Tote's 28 by 20). The Supply Yard (76 by 72) is placed 3 cells from the warehouse (`packages/sim/src/aiplayer/base/index.ts:622`), which put it about 6 units from the warehouse edge in the traced game. Null Directive's Tote stalls in 3 of 36 sides. Argent's Ferry flies and Fray's Tinker is infantry, and neither ever stalls.

Placement alone is not the fix. A scratch patch that kept a 48-unit lane still jammed, on the other start.

**This hits human players too.** A human's Haulers use the same dock code, so the fix belongs in the sim (2050 templates only), not only in the AI.

### C2. "Harvesters are not replaced" is mostly a counting artefact, plus two real gaps

- Every non-Fray side reaches its intended count of 3 harvesters: `gatherers` is 2 at normal (`tools/content/archetypes/defaults.json:47`), plus the centre's free one (`base/index.ts:182`). The decisions entry counted `built` (production events). The centre's free spawn is not a production, so it read as 2.
- 111 of 136 non-Fray harvester deaths (48-game sample) happen in the last minute, while the base is being overrun.
- **Real gap 1: a lost harvester waits for full price.** Of 25 mid-game losses, 7 were replaced. The replacement order needs the full price at the moment it is tried (`economy.ts:100`). Team orders keep spending smaller sums first, so an Argent Ferry (1,350) waited more than two minutes with $90 to $990 in the bank.
- **Real gap 2: a lost or emptied supply centre is never re-planned.** `Build Supply Center` is one-shot (`tools/content/build-ai.ts:142`), and the rebuild is skipped while the base is unsafe (`base/index.ts:344`).
- **One harvester count fits nobody.** The same `gatherers` count applies to a 1,350-credit, 8-box Ferry and a 150-credit Tinker. Argent spends about 2.8k a game on harvesters, Fray 0.6k.
- **Correction to the decisions entry:** the Hauler is trained at the Supply Yard (`u2050.Set_SupplyYard`), not the Assembly Plant.

### C3. Null Directive's brown-out count is mostly a metric artefact; the real fault is power-gated spending

**The metric.** The recorder counts every `powerChanged` event that has `brownOut` set (`packages/mapkit/cli/balance/record.ts:159`). Null Directive emits one each time a unit with power upkeep is made or dies. Measured properly:

| | brown-out entries per game | time browned out | time at tier 3 |
|---|---|---|---|
| Null Directive | 5.6 | 15% | 4% |
| Argent | 2.1 | 13% | not applicable |
| Kiln | 1.4 | 16% | not applicable |

**The real fault is money idling behind the power gates.** In minutes 2 to 8, Null Directive has less than 10 excess power and more than 1,000 credits banked in 35% of minutes. Its median bank is 1,390 against Fray's 290. Its team gates are `minExcessPower` 10 and 12 (`tools/content/ai/build-orders/null-directive.json:33-40`). Its army stops growing: 6.7k at minute 3 and 5.9k at minute 5, while Fray goes from 2.2k to 6.5k. The causes:

- Power is built reactively: `Build Power Ahead` fires only when excess is below 20 (`:28`).
- One Assembler builds every Reactor in turn.
- There are 12 Reactor slots, so power tops out at about 76.
- Reactors die: 7.9 of the 12.1 built in a game are lost.
- The gate checks a fixed number, not what the team will draw. A team of six to eight Stalkers draws 12 to 16 power against a gate of 10.

**Roster spend (step 5 roster work).** Null Directive also spends on units that kill little. Credits of enemy value destroyed per credit spent on the unit: Mites 0 (62k spent), Audit 0 (53k), Auger 0.13, Phalanx 0.2.

### C4. Fray's lead is not economy

Fray earns the least per minute (2,324), spends less than Argent (3,027 a minute against 3,612), and spends about the same on units (29.9k a game against 27.5k for Argent and 28.5k for Null Directive). What differs is the trade. Fray destroys 1.28 value for each value it loses. Argent manages 0.81, Kiln 0.84 and Null Directive 0.80. Its top earners are the Barb, the Nomad (2.63 value per credit) and the Sling (4.24).

So Fray's 83 to 92% is combat value per credit in the waves the AI chooses. It is not income. Kill credit goes to the last hitter, and the AI's fog exemption favours ranged units, so treat the per-unit figures as leads. Judge Fray only after C1 to C3 are fixed.

## Can 12 games per pairing resolve the gate? No

A pairing is flagged beyond 65/35 when its Wilson interval excludes 50% (`packages/mapkit/cli/balance/aggregate.ts:5`, `:278`).

| games per pairing | flagged if true 50% | 60% | 70% | 80% | half-width at 50% |
|---|---|---|---|---|---|
| 12 | 4% | 9% | 25% | 56% | ±25 pts |
| 48 | 3% | 21% | 75% | 99% | ±14 pts |
| 96 | 0% | 15% | 85% | 100% | ±10 pts |

At 12 games, a real 70% imbalance passes the gate three times in four. Both earlier rounds moved factions by less than the noise.

The "any timeout" flag (`aggregate.ts:280`) behaves the other way: it gets stricter as the sample grows. A true 2% timeout rate shows at least one timeout in 86% of 96-game pairings.

**Proposal:**
- **For the gate:** 96 games per cross pairing (map seeds 1 to 8 × sim seeds 1 to 6 × both starts) and 48 per mirror, 768 games in all.
- **For iteration:** 48 per pairing.
- **Cost:** the harness ran 96 games in 114 s with 4 jobs, so the gate set takes about 16 minutes at 4 jobs or about 7 at 10 (hoth has 18 cores).
- **Maps matter as much as seeds.** Kiln stalled in 0 of 8 sides on map 3 start 1 and in 5 of 8 on map 3 start 2.

## Fix order

Each step lands on its own. Steps 2 to 4 change 2050 sim or AI behaviour, so they move every 2050 scenario hash and the test saves: batch the re-record once, after step 4 (HANDOFF "Rules changes move hashes").

1. **Harness signals.** Mapkit only: no rules change and no hash moves. Risk: low.
   - Count brown-out transitions and the share of time browned out, by tier.
   - Add supply per minute and stall minutes per side.
   - Count harvesters alive, free spawns included.
   - Add the idle-bank share and value killed per value lost per faction.
   - Accept the larger gate set as an option.
   - Re-baseline on the 768-game set.
   - **Done when:** the report shows these per faction, and today's numbers reproduce the table above (Kiln 12 stalled sides of 36 on the 96 set).
2. **C1: no permanent harvester gridlock (sim, 2050 templates only).** Risk: high, because locomotion and dock code are shared with Zero Hour.
   - A 2050 harvester whose dock approach makes no progress gives way or gives up and re-plans, so a jam clears.
   - Placement may also leave a lane.
   - The mechanism is the coder's choice. A sketch: the approach fails after a bounded wait, as the wait-in-line phase already does, and a truck going to the warehouse yields to a loaded one.
   - **Done when:**
     - On the 768 set, no 2050 side has a stall minute while it has a centre, a harvester and stock within reach.
     - Kiln earns within 10% of Argent and Null Directive per minute.
     - A scenario with three Haulers jammed head-on clears within 30 seconds.
     - All 185 Zero Hour scenarios pass with hashes unchanged.
3. **C2: replacement and expansion (AI, 2050 factions).** Risk: ordinary.
   - A queued harvester order holds back team spending until it is afforded.
   - A lost or emptied supply centre is re-planned, as a repeating step rather than a one-shot.
   - The harvester count is set per faction from the harvester's price and load. The per-faction `gatherers` field from round 2 was reverted and can come back.
   - **Done when:** a mid-game harvester loss is replaced within 60 seconds in at least 90% of the cases where the base is not under attack, measured from the step 1 signals.
4. **C3: Null Directive power (build order and AI).** Risk: ordinary.
   - Plan power ahead of the team about to be built: the gate compares excess power with the team's total draw.
   - Add Reactor slots, or let the AI add Reactor entries itself.
   - Keep a second Assembler once escalation passes a set point.
   - Drop or replace the units that kill nothing (with the roster work).
   - **Done when:** in minutes 2 to 8, Null Directive is power-gated with more than 1,000 banked in under 10% of minutes, and its brown-out time is no worse than Argent's or Kiln's.
5. **Re-measure on the 768 set, then judge Fray (C4).**
   - Rerun duels using the AI's own wave compositions, then make the composition and roster changes of step 5.
   - Revisit `savesFor` and the credit gates only now: both earlier rounds were confounded by C1, with a third of Kiln sides earning nothing.

## Risks

- **Zero Hour.** Locomotion, the dock behaviour and `economy.ts` are shared with Zero Hour. Gate on the `u2050.` prefix and prove it with the 185 Zero Hour scenarios. Zero Hour's China trucks may have the same jam; that is out of scope unless solar.io says otherwise.
- **Determinism.** The fix must not read wall-clock time or iteration order over unsorted sets. The harness's built-in replay check (on by default) catches a break.
- **Hashes and saves.** Steps 2 to 4 together need one re-record of the 2050 scenarios and `npm run test-saves`.

## Decisions for solar.io

- **Gate size.** Adopt 96 games per cross pairing for gate 7.
- **Timeout rule.** Replace "no timeout flagged" with a rate, for example overall timeouts at most 3% with the Wilson upper bound under 8%. A zero rule fails more often the larger the sample.
- **Zero Hour trucks.** Leave Zero Hour truck behaviour as it is (the default here), or fix it there too.
