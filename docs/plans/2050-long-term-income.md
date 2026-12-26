# 2050 long-term income: one renewable source per faction

solar.io, 2026-11-20: "do all of the factions have some way to make money outside of supply stashes? ... I think they should all have some way to make money long term." Written against main `7435330b` (FI-8 closed, FI-9 QA merged). Zero Hour does not change.

**Recommendation.** Give each faction one renewable source tied to its signature rule, all on existing models and on the existing `exchange` component where possible, inside one shared income envelope, so FI-8's balance holds: Argent keeps the Exchange but it gets a cap and loses its stacking. Kiln gets **Overdrive** on the Fusion Furnace (heat). Fray gets **picking the bones** of empty supply docks (scrap). The Null Directive gets **Lease** on the Reactor (upkeep and power). Ready to implement once solar.io answers Q1 and Q2 (both have defaults).

## 1. What is true today

| Faction | Income besides stashes | Lasts after the stashes? | Why |
|---|---|---|---|
| Argent | Drop Pad **Exchange**: 25 money per point of spare power every 10 s (`docs/components/exchange.md`) | **Yes, but broken.** | It runs on power plants, which last. But it has no cap, and **every pad pays the whole surplus** (`packages/sim/src/supply/exchange.ts:81`; `maxSimultaneousOfType` 0). A Fusion Plant left idle (650, 6 power) pays 900 a minute, so it earns its cost back in 43 s, and three pads triple that. It is the best income in the game, uncapped, for a human |
| Kiln | Splicer Tap **siphon**: 3 a second for each Tap, at most 3 Taps (540 a minute) | **No.** | A cheap tier-1 upgrade flushes it. It is zero-sum, and late in a game it takes from an enemy who is also broke. Since D7 the AI builds no Splicers, so the Kiln AI has no income besides stashes |
| Fray | **Wreck salvage**: a Tinker earns 0.5 money per scrap and keeps the scrap. **Scrapyard**: sells scrap at 0.3, up to 10 a second | **No.** | Wrecks rot in 90 to 120 s and come only from fighting near the Tinkers. A turtling enemy or a lull leaves Fray with nothing, and the stream of wrecks shrinks as the other economies run dry. The Scrapyard only converts scrap that Fray already has |
| Null Directive | None | **No.** | |

**Anchors** (FI-8 round-2 gate, `/tmp/yx-lanes/fi8-r2/report.md`, 768 games):
- **Stash income.** Stash income is 3,013 to 3,086 a minute with three harvesters (Fray 2,605), about 1,000 a harvester. A dock holds 400 boxes × 75 = 30,000. A start has 2 mains (60,000) on standard resources.
- **Game length.** The mean game lasts 15:04 and the median 13:48. A side earns 33k to 46k from supply, so most gate games end before the mains are gone.
- **Non-supply income per game.** Argent 4,256, Fray 3,366, Kiln 2,388, Null Directive 2,274. Argent's lead of about 1,900 is most likely the Exchange; T0 confirms this by reason.
- **Idle bank.** Kiln 54% and the Null Directive 50% already bank money they do not spend. Argent and Fray are at 18 to 19%.

## 2. The envelope (one rule for all four)

- **Rate at full investment:** about **900 a minute**. That is 30% of a three-harvester stash economy and less than one harvester. Late-game income in today's timeouts is 1,200 to 1,400 a minute.
- **Investment to reach the cap:** about 3,000 to 4,500, so it pays back in **3.5 to 5 minutes**. A harvester pays back in about 30 s, so a source bought at minute 8 to 10 only pays off in games past the median, and the early game FI-8 tuned stays as it is.
- **Each source has a cost tied to the faction's rule and can be attacked.** None is passive: no building pays for just standing.
- **Originality** (`2050-originality.md` §2): each has an input. None is a timed crate drop, a captured neutral that pays, units inside a building that pays (Internet Center), or a one-time cash steal.

## 3. Design per faction

### 3.1 Argent: Exchange, capped (sustainable; fix it)
- **Pays once per player.** However many Drop Pads a player owns, captured ones included, the surplus is paid once per period.
- **New numbers:** 10 money a point every 10 s (60 a minute), counting at most **15 points** of surplus, so at most **900 a minute**. To reach the cap: the pad (2,800) plus 15 spare points (about 2.5 Fusion Plants, 1,625), 4,425 in all, paid back in 4.9 min.
- The pad's model, its button-free automatic payment and the Argent AI's "Build Exchange" step (escalation 16) stay.

### 3.2 Kiln: Overdrive on the Fusion Furnace (new; heat)
- **The toggle.** It is a no-target toggle on the furnace, like Sell Scrap. A player upgrade, **Overdrive**, researched at the Forge Works for **3,000**, unlocks it. It reuses the locked-until-upgrade pattern of `power.hackPower` `requiresUpgrade`.
- **While on:** the furnace pays **12 a second** and gains **5 heat a second**, reaching the cap of 100 in 20 s. While off it cools by 2.5 a second after 1 s.
- **Average pay.** Kept below the cap, a furnace is on a third of the time, which averages **240 a minute** each. Coolant (it exists, 1,600) halves the heat gain: half the time on, 360 a minute.
- **Limit:** **3 furnaces** at once: 720 a minute, or 1,080 with Coolant. Paid back in 4.2 min.
- **Past the cap** the existing `heat` rule applies to the furnace (`burnPerSecond`, splash to own objects nearby, `crowdStep`). A crowded furnace park left on burns itself down. That is Kiln's rule, and it needs no new one.
- **Reuse:** the `heat` component already runs on structures (Blockhouse, Rotary Turret). What is new: a heat input that is not a shot, and an `exchange` source that pays while the toggle is on.

### 3.3 Fray: picking the bones of empty docks (new; scrap)
- **The source.** An empty supply dock stays on the map (`deleteWhenEmpty: false`). It becomes a scrap source that only Fray Tinkers (`scrapGather`) can work, and it never runs out.
- **Rate:** at most **5 scrap a second per dock**, whatever the number of Tinkers (two fill it). The existing Tinker salvage pays 0.5 money a scrap, so a dock gives 150 money and 300 scrap a minute: about **240 a minute** with the scrap sold at the Scrapyard, more when the scrap goes into kits. Two mains and two expansions make about 960.
- **Map control is the cap.** Docks are far apart, and the enemy denies the income by killing Tinkers at the spent docks.
- **No investment, and it starts only when a stash is empty,** so it cannot change the early game. Docks with stock left give no scrap. Combat salvage and the Scrapyard stay as they are.
- **Reuse:** the dock model, `scrapGather`, the Tinker's auto-gather radius and the `doctrine/salvage.ts` targeting.

### 3.4 Null Directive: Lease on the Reactor (new; upkeep and power)
- **The toggle.** It is a toggle on the Reactor. A Core upgrade, **Grid Lease**, unlocks it for **2,500**.
- **While leased:** the Reactor's 6 power **leaves the grid** and pays **50 every 10 s** (300 a minute).
- **Limit:** **3 Reactors** at once, so at most 900 a minute. Leasing 3 Reactors takes away 18 power, the upkeep of 9 Stalkers.
- **Cost.** Taken together (the upgrade, 3 Reactors, and 3 more Reactors to replace the power), it pays back in about 4.4 min.
- **Into a brown-out.** A lease keeps paying when it causes a brown-out (Q2). The choice "money or army" is the Null Directive's rule. A brown-out never kills anything, so this rule does not let a faction kill itself.
- **Pay stops** when the Reactor is disabled (a hack or the Blackout) or dies. Reactors no longer count for victory (D5), but they are now worth raiding.
- **How it differs from Argent.** Argent's Exchange pays automatically on power nobody uses. A Lease takes power the army needs, one Reactor at a time.

### Rejected
- **The neutral `u2050.TechDerrick`.** It is a Zero Hour oil derrick by effect (capture it, it pays), and it would need art and a change to the map generator.
- **Null Directive units parked in a building to earn.** It is the Internet Center hacker by effect set.
- **Fray stripping map props.** It removes blocking props during play (paths change) and needs generator work.
- **A bigger siphon.** It is zero-sum, flushable and empty late in a game.

## 4. AI use

- **Shared gate.** The AI starts its long-term source at the Exchange's existing point (escalation 16) or once the stock within its harvesters' reach falls below 20,000, whichever comes first. The second condition is a new build-order field (`tools/content/build-ai.ts`), used by all four plans.
- **Argent:** keeps "Build Exchange". Once the pad stands, its power step holds a margin of about 15 points, using the economy plan C3's rule: power is planned against what the next team will draw.
- **Kiln:** researches Overdrive at the gate with 3,000 in hand. A new doctrine pass (`doctrine/overdrive.ts`, the pattern of `doctrine/scrapyard.ts`) turns a furnace on below 30% heat and off above 85%. It never goes past the cap, runs at most 3 furnaces, and presses at most once every 5 s per furnace.
- **Fray:** a Tinker with no stocked dock in reach goes to the nearest empty dock, two to a dock, nearest to home first. This is **sim auto-gather**, so human players' idle Tinkers do the same (the C1 lesson). The AI watchdog in `salvage.ts` sends Tinkers when supply has stalled. The Sell Scrap logic stays.
- **Null Directive:** researches Grid Lease at the gate. `doctrine/lease.ts` leases a Reactor only while excess power stays at or above 6 plus the draw of the next team. It ends a lease when the side browns out or a team waits for power. Its Reactor step adds 3 Reactors after the upgrade.

## 5. Re-checking FI-8 balance

Expected direction, written down before the runs (FI-8 §5, the amended protocol):
- **Argent:** slightly down (the Exchange is capped).
- **Fray:** up, in long games only.
- **Kiln and the Null Directive:** about flat, because their banks already idle.
- **Pairings:** all six within 2 SE of T0.

1. **T0** on `7435330b`, kamino (`~/tc-balance-run`, `--jobs 15`, FI-8 §3.1):
   - the gate set and the confirmation set (1,536 pooled), and the new **long set**.
   - The long set: cross pairings, `--resources low --expansions 0 --minutes 40`, map seeds 1 to 8, `--seeds 2`, both starts, 192 games.
2. **Per track:** on the gate set, games without the changed faction keep **identical state hashes**. If one changes, that is a bug, not noise.
3. **Final acceptance:**
   - all six cross pairings within 40 to 60 on the gate set and on the confirmation set;
   - unfinished games no worse than round 2 (4.8%);
   - the `balance compare` output against T0 recorded in `docs/decisions.md`.
4. **Long set acceptance:**
   - In every faction's sides that empty their stock, the median income per minute over the 5 minutes after depletion is **at least 500**.
   - The four medians are within 25% of each other.
   - The source pays in at least 80% of those sides.
   - Win rates are reported; they are not a gate (a new set).
5. **The knob.** If a pairing leaves the band, the only knob is that faction's cap or rate, one step at a time. FI-8's two-miss rule applies.

**Main risk: stalemates.** FI-8 §4.3 found timeouts are "two armies that both regenerate". Income that never ends adds regeneration. Watch the unfinished rate first. If it rises, lower the caps before anything else.

## 6. Tracks

All rules changes go through the design files (`docs/skins/2050/*.json`), `tools/content/archetypes` and `assignments.json`, then `npm run content -- build`. Never edit the generated rules JSON. When a rebase conflicts on generated files, rebuild them; do not merge them by hand.

| Track | Scope (files and subsystem) | Risk | Done when (each can fail today) |
|---|---|---|---|
| **A** Harness | `packages/mapkit/cli/balance/*`: `--resources`, `--expansions`; income per minute by reason; the minute each side's in-reach stock reaches 0; a post-stash income table | Low (no hash moves) | The T0 gate reproduces round 2's report byte for byte apart from the new columns. On the long set the table shows Kiln and the Null Directive near 0 after depletion |
| **X0** Seams (before B, C, E) | `supply/exchange.ts` split into one file per source, with shared toggle, `limit` (active toggles per player) and `requiresUpgrade` lock; `ExchangeConfig` in `packages/packs`; the build-order stock gate in `build-ai.ts` and `aiplayer` | Ordinary | `abilities/drop-pad-exchange` and the Scrapyard scenarios keep their hashes. A unit test: a fourth toggle over a `limit` of 3 is refused; a locked toggle is refused until the upgrade |
| **B** Argent | `argent.json`, the Exchange `power` source file, help `argent.md` | Ordinary | Scenario: two pads, surplus 20, pay 150 a period in total (today 1,000). Surplus 5 pays 50 |
| **C** Kiln | `kiln.json` (furnace toggle, Overdrive upgrade), `heat` input hook, `heat` exchange source, `doctrine/overdrive.ts`, `kiln.json` build order | Ordinary | Scenario: a furnace on pays 12 a second and reaches the cap at 20 s. Left on, it takes burn damage and a Kiln structure next to it takes splash. With Coolant the cap comes at 40 s. A fourth furnace is refused. AI test: the AI never passes 85% heat |
| **D** Fray | 2050 dock scrap source (a `u2050.SupplyDock` component, hashed only once active), Tinker auto-target, `salvage.ts` | **Risky** (dock code, and the C1 gridlock history) | Scenario: two Tinkers at an empty dock gather 5 scrap and 2.5 money a second together; a stocked dock gives no scrap; a Kiln player gets nothing. The 187 Zero Hour scenarios keep their hashes |
| **E** Null Directive | `null-directive.json` (Reactor toggle, Grid Lease), the `lease` exchange source, grid accounting for leased plants, `doctrine/lease.ts`, build order | **Risky** (power accounting is shared with Zero Hour; save state) | Scenario: a lease drops the player's production by 6 and pays 50 a period. Ending it restores the 6. A dead Reactor stops the pay. A checkpoint between two payments restores (`--checkpoint-omit` fails). The 187 Zero Hour scenarios keep their hashes |
| **G** Close-out (after all) | Gate, confirmation and long set (§5); one re-record of the 2050 scenario hashes; `npm run test-saves -- --check`; tooltips test (the new buttons need `abilityWords`); `content -- originality` and the ratchet unchanged; help text, `docs/components/exchange.md`, unit guide | Ordinary | §5 acceptance met. One VM-browser walkthrough each: Overdrive cycle, Lease, Tinkers at an empty dock |

**Order:** A and X0 in parallel, then B, C, D and E in parallel worktrees, then G.

**Art:** no new 3D art. Four 2D icons (two toggles, two upgrades) come from the existing ability-icon pipeline (about $0.12 each, as Sell Scrap's did) or reuse existing heat and power icons. The heat bar on selection already exists for the furnace.

**Determinism:** all pay is integer. Heat uses the deterministic-math module. Nothing draws from the RNG.

## 7. Questions for solar.io

- **Q1. Envelope size.** About 900 a minute at full investment: 30% of a stash economy, so "long term" means a slower game, not a second economy. Higher feeds stalemates; lower feels thin. **Recommended: 900.**
- **Q2. May a Null Directive Lease starve its own army?** Recommended: **yes**. It keeps paying into a brown-out; that is the faction's money-or-army choice. If it stopped at a brown-out, it would be Argent's Exchange again.
