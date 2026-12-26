# The Kiln buff and the campaign

Goal: every 2050 faction and general wins 40-60% of computer-against-computer games, and campaign missions stay winnable and fair.

**Recommendation: one set of Kiln numbers everywhere. Compensate the missions that measurably got harder with their own unit counts, and repair the tests that only recorded one lucky seed.** One mission (2.2 Rail Ghosts, Normal) is shown to be harder, and one extra Barb brings it back. 4.5 Hold the Load may be. The other failures are not caused by a harder campaign, and two of the seven files already fail on main.

Ready to implement: steps 1 to 3 now, steps 4 and 5 once the Kiln numbers stop moving.

Measured 2026-12-23: main `a1c6908fd` against the branch at `61bb28d39`. "Old" and "new" below are the Kiln numbers before and after the buff.

## What fails, and why

| Test file | Main | Branch | Cause |
|---|---|---|---|
| `turbine-hall` (Easy win, save and load) | **fails** | fails | Not Kiln. `a156c3c18` (builder and power fix, 12-23 14:41) broke it: its parent `732f85ac0` wins at 12.46 min; from it on, two halls are held at 15:00 |
| `act2-difficulty` | **fails** (2.4 only) | fails (2.4 only) | The same Turbine Hall fault. 2.1, 2.2, 2.3 and 2.5 are won on both |
| `rail-ghosts` (Normal) | passes | 3 of 4 convoys | **Kiln.** Fixed strike group, no economy, against Kiln Haulers and Rams with 10% more health. A convoy slips through |
| `hold-the-load` (Normal win) | passes | lost at 18.57 | Probably partly Kiln: script Levies and Breakers strike the nodes. The scripted player was already recorded at 9 of 12 seeds, and the test plays one |
| `firebreak` (Hard, idle, must lose on the clock) | passes, by 1 s | ends 38 ticks before 14:00 | Test margin. The machines raze the idle base at about 14:00 with either set of numbers. Easy and Normal wins pass |
| `playtestAct123` (3.1 Redcut only) | passes | the enemy army never arrives | Seed. On seed 64 the Kiln player wins at 9.41 before the army reaches the works. Seeds 1 to 3 still see it arrive |
| `objectiveGatherRegression` | passes | crew gathers, never presses | Seed. This is a skirmish between two computers, not a mission. No crew was stranded on seeds 1 to 12 |

Scripted wins over several seeds:

| Mission | Old numbers | New numbers |
|---|---|---|
| 2.2 Rail Ghosts, Normal (seeds 64, 1-9) | 9 of 10 | **5 of 10**; with one more Barb on Normal: 8 of 10 |
| 4.5 Hold the Load, Normal | 5 of 5 (64, 1-4) | 4 of 6 (64, 1-5) |
| 3.1 Redcut, Normal (64, 1-3) | 4 of 4, 9.4 to 10.1 min | 4 of 4, 9.4 to 9.9 min |
| 2.4 Turbine Hall, Easy (64, 1-5) | 1 of 6 | 4 of 6 |
| 2.4 Turbine Hall, Normal | 0 of 3 (64, 1, 2) | 0 of 3 (1, 2, 3) |

These samples are small; they show Rail Ghosts clearly and nothing else for certain.

## Options

| | Fixes | Cost and risk |
|---|---|---|
| **(b) One set of numbers, compensate per mission** (chosen) | All of it, with step 1 | Small data edits and test repairs. Later Kiln changes need the seed sweep in step 4 again |
| (a) Campaign keeps the old numbers | Four of the seven files | Possible today: the sim takes a start overlay (`SimSetup.overlays`), and a trial overlay of 175 patches loaded and gave the old results. But missions do not carry one, so it needs work in the page start, saved mods, restart, replays and saves. An overlay cannot add components, so Ironclad's removed +10% vehicle health could not come back. A Ram would have 415 health in a skirmish and 375 in a mission, with one manual for both |
| (c) Buff only in skirmish, as a hidden upgrade | Same four files | The same two-Rams problem, plus health modules on 21 units, a new grant for Standard Kiln, and the balance tool must grant it too |

Reconsider (a) only if the final numbers move more than about 15% from the old ones, or if step 4 finds more than three missions that need compensation.

## Done when

- Turbine Hall is won by its scripted player on Easy and Normal, on main.
- Every mission with Kiln in it that has a scripted Normal player wins at least 5 of 6 seeds, or no fewer than it does with the old numbers.
- The seven files pass on the branch.
- No mission file carries Kiln health or prices; only unit counts, cash or timers differ.

## Steps

**1. Turbine Hall, on its own branch off main** (not part of the Kiln work; blocks `turbine-hall` and `act2-difficulty`).
Trace the Easy game at `732f85ac0` (won) and `a156c3c18` (not won): what the autopilot's base builds, and where it stops. The two changes to check separately are `siteEdge` in `packages/sim/src/aiplayer/base/index.ts` and the under-construction power reservation in `aiplayer/economy.ts`. If the base stalls, fix the computer player. If it plays soundly and only the push is late, fix `pushHalls`. Do not lengthen the 15-minute limit to pass. Merge to main, then merge main into this branch.

**2. Rail Ghosts.** In `content/campaign/act2/rail-ghosts.json`, team `strike`, set Barb on Normal from 4 to 5 (Easy is already 5). Bump the mission `version` and update its pinned compiled hash and probe scenario. Leave Easy alone (won). Hard has no scripted win to compare, so list it for a hand playtest.

**3. Repair the tests that record luck.** Keep what each one proves.
- `firebreak`, Hard idle: assert the loss, `burn` failed and an end no later than 14:00 plus 60 ticks, without requiring the base to stand. Prove the farm clock separately with an idle Easy game, which nothing attacked in its first 12 minutes; check that it ends at 16:00 on the clock.
- `playtestAct123`, Redcut: play seed 2, where the army arrives at 8.18 min with both sets of numbers. Assertions unchanged; the raid and warning lines were not checked on that seed.
- `objectiveGatherRegression`: stop re-picking one seed after every balance change. Play seeds 1 to 4. On every seed: no crew idle for 1,800 ticks and no unexplained release. On at least one: a crew gathers, presses, and Kiln holds an objective at the end. (Today seeds 2 and 4 do; idle at most 637 ticks.)

**4. Campaign sweep, after the Kiln numbers are final.** The decision log still has Host and Ironclad at 60.4%, so expect one more change. Add the scripted players to one opt-in sweep test (mission, difficulty and seeds from the environment) so this can be rerun. Play Normal on seeds 64 and 1 to 5:
- Kiln as the enemy: 1.3, 1.4, 2.1, 2.2, 2.3, 2.4, 4.1, 4.3, 4.5.
- Kiln as the player, which may now be too easy: 3.1 to 3.5, and F with the Kiln side. Watch 3.3 The Line most: a fixed Host force with no base, whose Levies go from 125 to about 168 health.
- Below 5 of 6, play the same seeds with main's `content/packs/u2050-rules`. Only a mission that got worse is compensated, and only by its own counts, cash or timers. For 4.5, try one more Stalker in the Normal `muster` first.
- If a Kiln-player mission wins more than 15% faster than before, add enemy units there.
- 1.1 and 1.2 have no scripted Normal win. Ask Kaiya for one hand game each on Normal, plus 2.2 on Hard.

`hold-the-load` keeps a one-seed test; after the sweep, use a seed won with both sets of numbers (1 and 2 qualify now).

**5. Record it.** In `docs/decisions.md`, replace the "Open (slow list)" line of the Kiln entry: two of the six campaign files failed on main already. Add the rule: *one set of unit numbers for skirmish and campaign; a balance change reruns the campaign sweep, and a mission that got worse is compensated in its own file.* Update `docs/qa/campaign-normal-wins.md` with the seed counts.

Steps 2 and 3 can land with the Kiln change. The Kiln change should not merge before step 1 is on main and step 4 has run.

## Cost and risk

- Step 4 is the slow part. The probe behind this plan finished 42 games in 37 minutes with three workers on a busy kamino, so 15 missions on six seeds is roughly 80 minutes, before any retuning.
- **Risky surface:** the computer player's builder code in step 1. It affects every 2050 game, so rerun the brown-out test and a small balance sample, not only Turbine Hall.
- Scripted players measure change, not fairness. The hand games in step 4 are what covers feel.
- Saves made in a mission before the change are refused, as after any ruleset change.
