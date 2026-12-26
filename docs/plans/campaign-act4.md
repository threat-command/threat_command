# Campaign: build plan for Act 4 (missions 4.1 to 4.5) and the finale

Dec 21, 2026 · build plan for design phases C3 and C4, Act 4 (Null Directive, "Hold the Load") and F Restore · design: `docs/plans/campaign-2050.md` (3.1, 3.4, the 4.1 table, 4.2, section 5 rows) · lifts: `docs/plans/campaign-rework.md` (1.1 spacing standard, 3 for 4.2 and 4.5, 4 for A2 and A5 to A7) · models: `docs/plans/campaign-act3.md`, `docs/plans/campaign-act2.md` · format: `docs/formats/mission.md` · originality: `docs/plans/2050-originality.md` §2 · code read at `e67e3d534`.

**Recommendation: ready to implement, no blockers.** Act 4 and the finale need two engine additions and one screen addition. Everything else is already on main:
- **`brownout`**, a new condition: the player is browned out, optionally held for N seconds with a shown timer (A2's hold). 4.1's rule needs it, and 4.4 uses it to see the first Blackout land.
- **A side pick for the finale**, at compile time: `sides` on the document, and a `side` filter on list entries that works like a trigger's `difficulty`. One file plays as Argent, Kiln or Fray.
- **Briefing and board changes for the finale** (client only): a Side picker, per-side briefing and debrief text, and a "Campaign complete" screen.

Reused as they are: the deny list, `owns { team }` and timed holds (A6, A7), `areaHas.template`, `atLeast`, `placeObjects` (A5), `powerCut`, `pingStanding`, shown rings and allied teams. 4.2, 4.3 and 4.5 need no engine work. The Null Directive content the act names all exists: Fabricator, Audit, Mite, Blackout, the Tap and its flush, Grid Lease, and the Swarm, Colossus and Grid generals (section 1, row 12). Nothing is missing.

**Calls made here that solar.io can overrule (none blocks the build):**
1. **Teo Varga is Act 4's voice and carries the finale** (section 6). MERIDIAN still writes the briefings as fault logs.
2. **4.1, 4.3, 4.4 and F are designed here.** The sources give only their table rows. 4.2 and 4.5 follow rework section 3, with one change to 4.2 (row 4 below).
3. **The finale is one file with a side pick, not three files** (section 3, rejected alternative).
4. **Generals:** 4.1 Standard, 4.2 Swarm, 4.3 Grid, 4.4 Colossus, 4.5 pick. In F the player picks a side, then a general of that side.
5. **Feats are designed but not shipped.** `feats` is reserved for E9, which is not built (`docs/formats/mission.md`: "Reserved (E9)"). Each mission lists its two feats here, and no file carries them until E9 lands.

**Play-test risks: 4.2 Audit and 4.3 Lien.** 4.2 depends on the Fray AI tapping the leased Reactors by itself. 4.3 can run long, because "destroy one of them" means defeating an AI. Each brief says what to watch, and the QA walk checks those first.

## 1. Where the design meets the code

| # | The design says | The code says (at `e67e3d534`) | This plan |
|---|---|---|---|
| 1 | 4.1 "never brown out for more than 60 seconds" (D8 Grid Discipline) | `PlayerState.brownOut` and `brownoutTier` exist (`contracts.ts:2192`), and the director's view reads `players`. No condition reads them. Timed holds cover `areaHas` and `owns` only (`mission/director.ts:20`). | **E1**: a `brownout` condition, timed with A2's record. |
| 2 | 4.1 "start with one Assembler" | `base: "none"` places nothing (`simHost.ts:512`), and a group may hold any template. A bare player is never armed for defeat until it owns a structure that counts for victory. The Core, Fabricator and Intake count; the Reactor does not. | Bare start: one Assembler plus a placed Reactor (the substation). The validator treats a bare mission as having no base (S2 1,200, S3 2:00). This plan holds 4.1 to the base numbers anyway (section 2). |
| 3 | 4.2 hidden Fray cells, Taps on the leased Reactors | The Jack and the Wire are stealthed while still (`fray.md`). Script units take only move, attack-move and guard. The Fray AI runs its own tap missions (`aiplayer/doctrine/taps.ts`). A detector marks a Tap, and a free Mite flushes it (`tap/index.ts`). `pingStanding`, `areaHas.forSeconds` and shown rings all exist. | Nothing new. Watch item: the AI must tap on its own (section 2, 4.2). |
| 4 | 4.2 "home: destroy the Hideout" | A Fray Hideout packs into a Caravan, which swaps its template, so `owns { template: Hideout }` reads 0 while it is packed. | The runner's own team stays the target. If it gets home, it guards inside the Fray yard and the clock restarts. |
| 5 | 4.3 Argent and Kiln allied | The AI picks targets by `relationship === 'enemies'` (`aiplayer/base/index.ts:710`). The challenges already ally AIs by team. The validator calls a slot hostile when its team differs from slot 1's (`missionValidate.ts:462`). `powerCut` takes any slot (`handlers.ts:60`). | Both AIs on team 2. Nothing new. |
| 6 | 4.4 "time the Blackout" | A Blackout cuts power for every enemy, script players included, for 10 s, and switches off their defences, production and radar whatever they run on (`hack/blackout.ts`). Recharge is 150 s. `superweapons: "none"` refuses only building one (`commands/availability.ts:178`). A placed superweapon charges from the moment it is placed (3.5's silo). | The mast is a placed object. `brownout { player: 3 }` sees the first Blackout land: slot 3, the script player, has power the mission sets, so only a Blackout or a lost plant browns it out. Argent's AI browns out by itself, so player 2 is not used (M4.4 revision). |
| 7 | 4.5 six nodes, a timetable | A6, A7, timers and `spawnTeam` and `orderTeam` all exist. | Nothing new. |
| 8 | F "player's pick of Argent, Kiln or Fray" (decisions.md 2026-12-20, "Finale") | A document fixes the human's faction. `compileMission` resolves only `general: "pick"` (`mission.ts:205`). `finaleOf` returns null for a one-mission act (`campaign/model.ts:220`), so winning F would say nothing. | **The side pick** (section 3): U0 compiles it, E2 validates it, E3 shows it. |
| 9 | F allied computer players | No mission yet has an AI on slot 1's team. `mission.end` with a win names slot 1 and its allies (`campaign-act1.md`, row 4). The validator already exempts allies from spacing. | No new code. MF's first hour proves it (section 2, F). |
| 10 | Generals: Standard first, then the act's three, then pick | Swarm gives up the Mandate and Auger. Colossus gives up the Ripper and Spindle. Grid gives up the Auger and Phalanx, starts with the Herald, and offers the Lien as a rank 2 card (`null-directive.md`). Keys are `swarm`, `colossus` and `grid`. | 4.2 Swarm (many cheap searchers; small units draw less power while Taps darken the Reactors). 4.3 Grid (the mission's namesake Lien is its card). 4.4 Colossus (big walkers that outlast the defences waking up again). No mission needs a unit its general gives up. |
| 11 | Feats | `feats` is reserved for E9 and absent from all 15 committed missions. | Listed per mission here; nothing in the files. |
| 12 | The Null Directive's units and powers | All exist: `u2050.Fabricator`, `Audit`, `Mite`, `Blackout` (`Power_Blackout`), `Core`, `Reactor`, `Assembler`, `Herald`, `Lien`, `Upgrade_GridLease`, `Upgrade_EscalationProtocol`, and `Upgrade_GeneralSwarm`, `Colossus` and `Grid`. The skirmish AI fields the faction and fires the Blackout. "Tap" is not a Null Directive unit: it is the hacker's field role (the Fray Wire's here). The Null Directive's part is marking a Tap (Audit) and flushing it (Mite). | No content dependency. |
| 13 | The board | The board is generic. Act 4 needs an `act.4` card and the finale an `act.5` card. `compareNumber("F")` is NaN, which is harmless while F is alone in its act. | U0 adds the cards. E3 handles the last act. |

Every addition follows the act rule: **present only when used.** A document with no `brownout` and no `sides` compiles to the same hash and writes the same bytes as before.

## 2. The missions

These are content briefs. The content coder places the areas and objects (a point may move up to 150 for passability; the validator has the last word), picks the counts, and tunes cash and timers until the headless tests pass. Files are `content/campaign/act4/<id>.json` and `content/campaign/words/<id>.md`. The default difficulty is Easy. Board order: 4.1, then 4.2 to 4.4 in any order, then 4.5, then F.

Spacing (rework 1.1) on 6,000 maps is S1 3,800, and S2 1,800 with a base (1,200 without). On Saltreach (4,800) it is 3,200 and 1,500. Six-start maps: start 1 (3000,800), 2 (1094.7,1900), 3 (1094.7,4100), 4 (3000,5200), 5 (4905.3,4100), 6 (4905.3,1900). Neighbours are 2,200 apart, one start apart is 3,811, and opposite is 4,400, so every hostile AI below sits on a non-adjacent start. Every AI has `noRushMinutes` of at least 6. Missions tune AI levels, guards and timers, never a stat.

**4.1 Boot (`boot`), Hollowmere, Standard. Grow a base.**
- **Players and spacing.** The Null Directive is slot 1 with `base: "none"`, start 1. Group `boot` (one Assembler) and a placed Reactor (owner 1, team `substation`) stand at area `substation`, beside the north-west hamlet: its church is at (1685,722) and its supply dock at (1772,874), 1,317 from the start-1 hollow. Kiln AI is slot 2 at start 4 (3000,5200): 4,588 from the substation and 4,400 from the hollow (S1). `noRushMinutes` is 8 on Easy, 7 on Normal and 6 on Hard. There is no script player. Nothing hostile stands within 1,800 of the substation or the hollow, and S3 is held at 6:00, 5:00 and 4:00, the base-mission numbers.
- **First minute.** At 0:05 MERIDIAN's boot log reads: 1 Assembler, 1 Reactor, load "Hollowmere north-west, 212 households, supply 0". Objective `boot` opens: a Core, a Fabricator and four Reactors standing. At 0:20 the camera pans to the hollow. At 0:30 Varga speaks. The decision comes in the first minute: boot at the hamlet beside the Reactor and its dock (exposed), or walk the Assembler 1,317 to the hollow (two docks, three mouths). Either way it is moving or building before 1:00.
- **Rule.** A grid fault loses: `brownout { player: 1, forSeconds, timer: "fault" }` held 90 s on Easy, 60 s on Normal and 45 s on Hard (three triggers filtered by `difficulty`). It shows as a "Grid fault in" countdown that resets when supply returns.
- **Twist: the load.** It comes when `boot` completes, or as a fallback at 9:00 on Easy, 8:00 on Normal and 6:00 on Hard. Flags set by difficulty-filtered triggers mean one `load` trigger does the spawn. MERIDIAN takes the hamlets' load: `spawnTeam load`, which is slot 1's own frames (Writs, the player cannot build them yet), guarding the hamlet. Every Null Directive unit draws power, so the gift is a burden: tune the count so four Reactors fall about one Reactor short on Normal. `startTimer carry` follows: 5:00 on Easy, 6:00 on Normal and Hard.
- **Win:** `timerDone carry` and `objective boot is complete`. **Loss:** the grid fault, or slot 1 defeated (armed once the Core stands).
- **Tech:** deny `Spindle`, `Phalanx`, `Auger`, `Mandate`, `Writ` and `Blackout`, and set `superweapons: "none"`. Cash is $5,000.
- **Feats:** *Clean boot*, never browned out. *Fast boot*, `boot` complete by 6:00.
- **Hard idle loss:** the load lands at 6:00 on one Reactor, and the fault fires at 6:45. It does not depend on the AI.
- **Confirm first:** the autopilot (the Null Directive AI on slot 1) can boot from one Assembler. If it cannot, the driver issues the Core and Reactor builds itself. That is driver code, not an AI change.

**4.2 Audit (`audit`), Saltreach, Swarm. Hunt. Play-test risk.** As rework 3, with these build notes:
- **Players and spacing.** The Null Directive is slot 1 at start 1 (800,800) with a base and a starting search group (Stalkers, Rippers, one Audit and two Mites; counts by difficulty). Four leased Reactors (owner 1, team `lease`) stand by the four town warehouses round the harbour ((1804,2400), (2400,1804), (2996,2400), (2400,2996)) and give most of the player's power. With $4,000 cash, building more is a trade. Fray AI is slot 2 at start 3 (4000,4000), 4,525 (S1), general `ghost-cell`. A Fray script player (slot 3, team 2, `colorOf` 2) holds cells `cellA` to `cellD`: Jacks and Wires, stealthed while still. Each stands in a shown fault area by one of the four town blocks, at 1,681, 1,873, 2,852 and 2,968 from the start (S2 1,500, or twice their range).
- **First minute.** At 0:15 MERIDIAN logs "leased supply 4 Reactors, line loss 11%" and the four fault areas. The camera stays with the person. The shown `window` clock starts: 24:00 on Easy, 22:00 on Normal and 18:00 on Hard. The search group reaches fault A at about 1:00.
- **Rule.** A slot-1 unit that stays 10 s in a fault area (`areaHas forSeconds 10`) locates the cell (`pingStanding { team }`, a camera pan, a line). An Audit lets the army shoot it. Meanwhile the Fray AI taps the leased Reactors on its own. A tapped Reactor goes dark in spells and the player browns out; an Audit beside it marks the Tap, and a free Mite flushes it.
- **Twist.** When the third cell dies, the last one breaks cover and runs for the Fray yard along the shore road. Four `run` triggers do this, each `atLeast 3 of teamDestroyed` plus `not teamDestroyed` its own cell, then `orderTeam move` via the shore areas. It is announced with a camera pan. If it gets `home` (`areaHas { team }`), it guards inside the yard and `window` restarts at 6:00: a longer road, never a dead end.
- **Win:** all four cells `teamDestroyed`. **Loss:** `timerDone window`, or slot 1 defeated.
- **Tech:** `superweapons: "none"`. **Feats:** *Clean books*, no leased Reactor lost. *Caught*, the runner never reaches home.
- **Watch (why it may fall to 3):** if the Fray AI never taps a leased Reactor, the mission is half its idea. Log the tap events in the headless run. If there are none on Easy and Normal, bring solar.io a scripted tap order (`orderTeam` with `order: "tap"`, a director-only unit command, about 2 agent-hours, risky tier) as a later addition. Do not add it in this act. Also confirm the cells are stealthed from the first tick and stay hidden under `guard`.

**4.3 Lien (`lien`), Ironvale Yards, Grid. One against two. Play-test risk.**
- **Players and spacing.** The Null Directive is slot 1 at start 2 (1094.7,1900) with a base. Argent AI (slot 2) is at start 4 and Kiln AI (slot 3) at start 6, both on team 2. Each is 3,811 from the player and 3,811 from the other, so neither is next to the player and they cannot easily cover each other. AI levels by difficulty: Easy easy/easy, Normal easy/normal, Hard normal/hard (tune). `noRushMinutes` is 8 on Easy and 6 on Normal and Hard. Script players are slot 4 (Argent, `colorOf` 2) and slot 5 (Kiln, `colorOf` 3), both team 2.
- **The lien points.** These are two rail crossings, each where one side's supply meets the grid: `lienA` at C34 (about 2047,4650, at Argent's door) and `lienK` at C61 (about 3953,1350, at Kiln's door). Both are 2,910 from the start and guarded by script units (S2). Shown rings.
- **First minute.** At 0:20 MERIDIAN files the lien and names both crossings. The camera stays with the person. The Herald and the starting group leave at once. Both routes are the same length, so the choice is made before 1:00.
- **Rule.** Holding a lien point 30 s (`areaHas forSeconds 30`, shown) cuts that side's power: `powerCut` for 75 s on Easy, 60 s on Normal and 45 s on Hard, once per side. Argent's defences go dark. Kiln's turrets do not need power, but its production slows. Which side to cut, and when to push, is the mission.
- **Twist.** The first lien called brings the other side's answer. A 30 s timer, then a relief column in that side's colours leaves its own yard for the player's base, announced.
- **Scripted pressure.** Joint offensives at 11:00 on Easy, 9:00 on Normal and 7:00 on Hard, then every 3:00. They spawn at the empty yards, starts 1 and 3 (2,200; S2 is 1,800, or twice the range, which is larger), and attack-move on the player's start. This gives the Hard idle loss without the AI.
- **Win:** `any [playerDefeated 2, playerDefeated 3]`. **Loss:** slot 1 defeated.
- **Tech:** `superweapons: "none"`. **Feats:** *Both collected*, both liens called. *Foreclosed*, won by 25:00.
- **Watch (why it may fall to 3):** length. Defeating an AI outright can drag; 2.1's Normal loss is the precedent. If the Normal win runs past 35 game minutes, tune the AI levels and the relief, never a stat. If it is still out of reach, bring solar.io a narrower target: headquarters plus production (`atLeast` over `not owns` per template, no engine work).

**4.4 Blackout (`blackout`), Brightmesa, Colossus. Superweapon timing.** Revised Dec 21 after the first build stalled (three rounds, no Easy or Normal win). What failed and what changes:

| Failed in the build | Cause | Revision |
|---|---|---|
| Army lost 22 to 7 units by 8:00; Hub stood | It walked about 360 under fire into each 10 s window (Null Directive walkers move 26 to 36 a second), fought Argent's full base late, and had no reinforcements ($1,500 cash) | Strike at 2:30, before an easy AI has an army. A staging area out of every defence's range and under 330 from the gate. $8,000 cash |
| Player browned itself out | 12 Mandates and 10 Writs draw 132 | A strike that draws 54, on 10 placed Reactors |
| Failover detection on a 9 s hold, thin margin | Argent's AI browns out by itself | Read slot 3, whose power the mission fixes: `brownout { player: 3 }`, no hold |
| Three targets 3,811 apart | Failover hubs at the canyon heads of starts 1 and 5 (and a later Command Hub is refused: its 20,000 Tap Cannon range sets a 40,000 spacing floor) | Two unarmed relays in the Hub's own canyon head, placed at the start, shown only at the failover |

- **Players and spacing.** The Null Directive is slot 1 at start 3 (1094.7,4100), with a base, general `colossus` and $8,000 cash. Argent AI (slot 2) is at start 6 (4905.3,1900), 4,400 away (S1), general `hardlight`. AI level is easy on Easy, easy on Normal (as 4.3) and normal on Hard. `noRushMinutes` is 9 on Easy, 7 on Normal and 6 on Hard. Argent script player slot 3 (`colorOf` 2, team 2) owns the post, the Mesh ring and the relays. Every structure it holds from the start stands in start 6's canyon head at least 3,824 from start 3 (S1, checked). Points may move up to 150 for passability, but S1 holds.
- **Slot 1's placed objects.** A Blackout mast (team `mast`) at about (1000,4400) charges from placement, so it is ready at 2:30 and every 2:30 after (confirmed in the first build). Ten Reactors (team `farm`) stand in the back half of start 3's head. They supply 60 against a draw of 57 (the strike's 54 and the mast's 3), and the Core's 4 covers the autopilot's first buildings.
- **The strike** (team `strike`, area `camp` at about (1380,3800), the same on every difficulty): 6 Mandates and 6 Augers. Mandates screen infantry, and Augers break structures (36 a second each against the Hub, 30 against a defence; Argent's defences do about 5 a second to them). The driver owns it, and autopilot units join after the Hub. No Writs: they outrange a Rail Battery and so need no Blackout.
- **Slot 3's Mesh.** `objects` lists the plants first, so slot 3 is never short on tick 0.
  - `feed`: 3 Fusion Plants behind the Hub at (5150,1750), (5200,1950) and (5150,2150). Supply 18 against a draw of 14 (2 Rail Batteries 4, 6 Interceptors 6, 2 Ops Centers 4). If one falls, slot 3 runs short, and its whole ring stays dark for good. The player who reaches it earns that.
  - `ring`. The gate, facing the spoke mouth: Interceptors at (4450,2050), (4520,2250) and (4520,2400). The yard: Rail Batteries at (4800,2150) and (4750,1800), and an Interceptor at (4700,2000). The side mouths: an Interceptor at (4500,1600) (north) and one at (4850,2450) (south).
  - `failover`: unarmed Ops Centers, relay N at (4550,1500) and relay S at (5050,2400), each about 530 from the Hub.
  - `ringHard` (`later`, placed at 0:01 by a Hard-only trigger; S2): a Rail Battery at (4600,2150), 381 from `wall` so Hard's staging is under fire, and an Interceptor at (4450,1900). Slot 3's draw becomes 17 of 18.
- **The staging area `wall`** (shown) at (4250,2300), inside the spoke mouth. The gate Interceptors are 275 to 320 from it, past their 230. Both yard Rail Batteries are 570 and 707 away, past their 450. In a window, the Mandates walk about 120 and fire for about 6 s, and the Augers arrive as it ends, when the gate can barely hurt them. The Hub is 768 from `wall`.
- **Guards** (slot 3, `units`). `post` at (3000,3000), 2,200 out (S2): 2 Wardens and 1 Lancer on Easy, 2 and 2 on Normal, 2 and 3 on Hard. `guard` at area `yard` (4650,2000): 2 Wardens on Easy, 3 Wardens and 1 Lancer on Normal, 4 Wardens and 2 Lancers on Hard.
- **First minute.** At 0:01 the shown `island` clock starts: 22:00 on Easy, 20:00 on Normal and 18:00 on Hard. At 0:15 MERIDIAN names the survey post. At 0:30 Varga names who used to work the substation. At 0:40 MERIDIAN describes the ring and `wall`. No opening line moves the camera. The post sits on the straight road to the spoke mouth, so the strike is moving by 1:00, and clearing the post (optional `post`) is the way to the wall.
- **Rule.** A Blackout darkens every enemy for 10 s. Fire it with the strike at `wall`, and push the gate and then the Hub in one go.
- **Normal's ring** has two more Rail Batteries (`ringNormal`, placed at 0:01 by a Normal-only trigger) at (4740,2300) and (4760,2120), both out of reach of `wall`. Slot 3's draw becomes 18 of 18. Act 4 playtest: the strike won with or without the Blackout, so the guard is heavier while it has power.
- **Twist: failover.** It fires when the Hub falls (`not owns { player: 2, template: "u2050.CommandHub", count: 1 }`). It does not watch `brownout`: a Blackout browns slot 3 out too, so the line played with the Hub standing (Act 4 playtest). Then:
  - MERIDIAN logs a failover, and `pingStanding { team: "failover" }` shows the two relays that were standing quiet;
  - the primary `hub` completes, so the objective strip moves on, and the hidden primary `relays` opens;
  - the camera pans to relay N;
  - Varga says she built the failover and is sorry it works;
  - one MERIDIAN log answers her (act rule 3).

  The relays sit in the side mouths under their mouth Interceptors and the yard's reach. Each Blackout after that covers one push. *Three for three* is the intended line: the Hub, relay N, relay S.
- **Win:** `not owns { player: 2, template: "u2050.CommandHub", count: 1 }` and `teamDestroyed failover`; both primaries complete. **Loss:** `timerDone island`, or slot 1 defeated.
- **Tech:** `superweapons: "none"` (Argent builds none; the mast is placed). `after: ["boot"]` (the draft has `deep-bore`). **Feats:** *Three for three*, won with three Blackouts or fewer. *Mast intact*.
- **Expected scripted run (Normal), and why it should win:**

  | Time | What happens |
  |---|---|
  | 1:15 | Post cleared |
  | about 2:05 | Strike at `wall` |
  | 2:30 | Blackout 1; failover shown |
  | about 2:45 | Gate down (Mandates near 1,000 damage in the window, then Augers and Mandates together near 350 a second) |
  | about 3:30 | Hub down (2,200 at about 430 a second, under 2 Rail Batteries and 1 Interceptor at about 12 a second each against a Mandate) |
  | 5:00 to 8:00 | Relays (1,200 each) on Blackouts 2 and 3, or forced |
  | 6:00 to 9:00 | Win |

  It should win for four reasons:
  - the decisive fight comes before an easy AI has built much;
  - the strike's power is placed, so it never browns out;
  - every target is within about 550 of the Hub;
  - nothing depends on a hold or on the AI's own power.

  That leaves 11 minutes of clock on Normal. The margin is deliberately generous. Hard and solar.io's play test set the bite. Loosen nothing more until Easy and Normal are green.
- **Mission acceptance** (on top of the common list):
  - Easy and Normal won inside 15 game minutes, with at least one Blackout fired before the Hub fell. The `failover` flag is set when the Hub falls, not on the launch. The Hub falls within 60 s of a launch.
  - Hard idle loss by `island` at 18:00.
  - Easy idle: first damage at 6:00 or later.
  - Save and load just after the failover is shown.
- **Logged, not a gate (for solar.io's play test):** the same strike sent at the Hub at 2:30 with no Blackout, on Normal. Log the Hub's state and the strike count at 6:00. Argent's defences do about 12 a second to a Mandate, so against this ring a Blackout saves roughly one Mandate per window. If the no-Blackout run also wins easily, that is solar.io's call (open question 1 below), not another tuning round.
- **If Normal still fails, tune in this order, then stop:**
  1. Geometry: gate Interceptors 330 or less from `wall`, every Rail Battery 470 or more from it.
  2. Normal's `guard` and `post` at Easy counts.
  3. Two more Mandates, with two more Reactors.
  4. A gate of 2 Interceptors.

  Never touch a stat, the AI or the Blackout's length. If the ladder runs out, stop and bring the log to the architect: the strike at each launch, the AI's unit count, and what of slot 3 still stands. Do not start a fourth round.
- **Confirm first:**
  1. Slot 3 is not browned out in the first 300 ticks of an idle game.
  2. A Blackout makes `brownout { player: 3 }` true on its launch tick. Script players share the economy's `sabotagePower` path (`player/economy.ts`), so the expected answer is yes.
  3. The placed mast fires under `superweapons: "none"` (done in the first build).
- **The first build's drafts** (`blackout.json`, `words/blackout.md`, `blackoutDriver.ts`, uncommitted in this worktree):
  - Keep the mast, `camp`, `post`, the clock and the trigger skeleton.
  - Drop the slot 2 `mesh` Fusion Plants, the 9 s hold, `failover` and `failring` as `later` objects, and 10 of the 20 Reactors.
  - The words need the relays instead of the canyon heads, and the new answer line.
- **Open questions for solar.io:**
  1. Should the Blackout be strictly needed (a bigger ring or a smaller strike, mission numbers), or only the best way in (this design)?
  2. A win in 6 to 9 minutes on Normal is short for a superweapon mission. Is that acceptable for the first cut?

**4.5 Hold the Load (`hold-the-load`), Hollowmere, pick. Hold a network.** As rework 3, with these build notes:
- **Players and spacing.** The Null Directive is slot 1 at start 1 with a base. Six nodes are Reactors (owner 1, team `grid`) by the six lakeside lodges: two at 1,486 from the start, two at 2,379 and two at 3,018 (the far pair is 1,486 from Argent). Argent AI (slot 2) is at start 4, 4,400 (S1). `noRushMinutes` is 8 on Easy and 6 on Normal and Hard. Script players: slot 3 Kiln, slot 4 Fray and slot 5 Argent (`colorOf` 2), all team 2. Strikes spawn at starts 3 and 5 (3,811) and at start 4's lakeside mouth (at least 1,800; S2).
- **First minute.** At 0:10 MERIDIAN lists the nodes and the households on each; `pingStanding { team: "grid" }`. At 0:30 Varga says she will name every strike's node before it lands. The camera pans to the far pair. The decision is made in the first minute: send the starting group to the far pair before Argent's no-rush ends, or write them off.
- **Rule.** The shown `bell`: 20:00 on Easy, 21:00 on Normal and 22:00 on Hard. Strikes come on a timetable: the first at 6:00 on Easy, 5:30 on Normal and 5:00 on Hard, then every 2:00, alternating Kiln (from start 3) and Fray (from start 5). Each is announced 45 s ahead with its node's name written on its ring and on the radar (each node has its own shown, named area) and a radar mark on that node; the camera stays where the player has it. A node already dark gets no warning and no strike; the joint strike comes anyway, and its lines say Tarn Green is dark. A fallen node is named in its own line, or in the line that ends the mission.
- **Twist.** The joint strike, at 14:00 on Easy, 13:00 on Normal and 12:00 on Hard, is named 60 s ahead: Kiln, Fray and Argent script teams hit one node from three directions.
- **Win:** `timerDone bell`. **Loss:** `not owns { player: 1, team: "grid", count: 3 }`, or slot 1 defeated.
- **Tech:** the whole roster, `superweapons: "none"`. **Feats:** *All six* nodes at the bell. *Five or more*.
- **Hard idle loss:** the strikes take unguarded nodes, so it is scripted. **Performance:** the tick bench runs here (design section 8).

**F Restore (`restore`), Coldwater Basin, pick a side, then a general. Allied assault.**
- **Players and spacing.** `sides: ["argent", "kiln", "fray"]`. Slot 1 is human with `faction: "pick"`, at start 1, team 1. Slots 2 and 3 are ally AIs at starts 2 and 6, team 1: the two sides not picked, in the order of `sides`. They are written as per-side `players` entries with `side` lists. Their level is Normal on Easy and Normal, and Easy on Hard, because a weaker ally makes the mission harder. The Null Directive AI is slot 4 at start 4, 4,400 (S1). `noRushMinutes` is 8 on Easy and 6 on Normal and Hard. A Null Directive script player (slot 5, `colorOf` 4) holds:
  - the feeds `feedW` and `feedE`: Reactors with Sentinel rings, behind starts 3 and 5, each at least 3,811 away (S1);
  - the core `core`: three structures behind start 4 at the south dam (a Core and two Reactors stand in);
  - the waves.

  Each ally faces one feed (start 2 is next to 3, start 6 next to 5), and the player faces the core.
- **Per side:** slot 1's starting group (`units` entries with `side`), the cards `restore.brief.<side>` and `restore.debrief.win.<side>`, and a few side-only `say` triggers.
- **First minute.** At 0:10 Varga speaks on the shared channel (every pick): three sides on one channel for the first time. The camera stays with the person. Optional `relay`: a machine relay crew on the west dam hall (about 1987,2611), 2,075 away (S2). "First one there opens the shore road." The starting group reaches it at about 1:15. It does not depend on capturing anything, so every side can do it.
- **Rule.** The feeds power the core's guard: the script player's Sentinels and Vetoes draw on its Reactors, as 3.2's relay did. Break both feeds and the guard goes dark, or punch straight through.
- **Twist: shed load.** The first feed down, or a fallback at 14:00 on Easy, 12:00 on Normal and 10:00 on Hard, makes MERIDIAN shed the humans. Varga announces it 30 s ahead, then `powerCut` hits slots 1 to 3 for 30 s on Easy, 45 s on Normal and 60 s on Hard, and a wave leaves the core. Each pick feels it differently: Argent's defences go dark, Kiln's turrets keep firing, and the Fray have no grid and lose nothing (Haskett's line). That is the replay reason to try another side.
- **Scripted pressure.** Waves from the core at the player: from 10:00 on Easy, every 4:00; from 7:00 on Hard, every 3:00.
- **Win:** `teamDestroyed core`. **Loss:** `timerDone lock` (32:00 on Easy, 30:00 on Normal, 26:00 on Hard, "MERIDIAN seals the core"), or slot 1 defeated. An ally falling is not a loss. The lock is the Hard idle loss: the allies may defend an idle player's base, so the waves cannot be trusted to do it.
- **Tech:** the picked side's whole roster, `superweapons: "none"`. The Null Directive AI's own Blackout would hit all three sides; the shed load plays that beat. **Feats:** *Nobody left behind*, both allies standing at the win. *Restored by 25:00*.
- **Confirm first:** an AI on slot 1's team
  - plays its side;
  - neither gets nor gives the person's Easy help;
  - is named a winner by `mission.end`;
  - does not count for S3, which counts slot 1's objects only.

  This is host behaviour. If any part fails, it goes back through U0's files, not into the mission.
- **Performance:** three AI controllers on a 6,000 map. The tick bench runs here too.

## 3. Engine and contract (what U0 pins and E1 to E3 build)

**Document** (`gen.mission/0`; absent when unused):
- Condition `{ type: 'brownout'; player: Slot; forSeconds?: number; timer?: string }`. It is true while the player's `brownOut` is set (any deficit; for the Null Directive, tier 1 or more). `forSeconds` and `timer` mean what they mean in A2, with A2's limits: top level of a trigger's `when` only; reset on the tick power returns; the shown timer starts and clears with the hold.
- `sides?: string[]`: the faction ids the person picks from (two or more). Slot 1's `faction: "pick"` is allowed only with `sides`.
- `side?: string[]` on any entry of `players`, `units`, `teams`, `objects` and `triggers`. The entry is compiled only for those sides, and the list never reaches the compiled form, exactly as a trigger's `difficulty` list does.
- `compileMission(doc, difficulty, general, side)`. `side` defaults to the first of `sides`. The compiled shape does not change, because it holds concrete factions. `MissionStart` gains `side?`.
- Words: the briefing reads `<words>.brief.<side>` before `<words>.brief`, and the debrief reads `<words>.debrief.win.<side>` before `<words>.debrief.win`.

**Sim (E1):**
- `brownout` is a case in `holds`. It reads `world.players[p].brownOut` and is pure.
- `timedArea` (`director.ts:20`) widens to `brownout`, so the hold record, its hash tag `0x68` and its checkpoint field stay A2's, unchanged. The presence test at `:38` includes it.
- **No new state.** A mission without a timed `brownout` writes the same bytes.

**Validator (E2)** refuses:
- a `brownout` naming no slot; a timer without `forSeconds`; a timed `brownout` inside `any`, `not` or `atLeast`;
- `sides` with fewer than two entries, an unknown faction or a repeat;
- `faction: "pick"` without `sides` or on a player that is not the human;
- a `side` list without `sides`, or one naming a side not listed.

It also validates **every side's projection as a whole mission**, spacing included, with errors prefixed `[side kiln]`. `tools/content/lib/missions.ts` checks each side.

**Screens (E3, designer):**
- A Side picker in the briefing: three cards in each faction's look, one line each. Then that side's General choices.
- Per-side briefing and debrief cards.
- The progress record keeps the pick (an optional field; the store's byte-for-byte round trip test covers it).
- The results screen lists the ally AIs as allies.
- The last act's single mission, when won, shows "Campaign complete" (card `campaign.complete`, seeded by U0).

**Rejected:**
- **Three finale files** (`restore-argent` and so on). There would be no compile change, but the files drift apart, the board needs a grouping rule so they show as one card, and progress needs three ids that mean one mission. A generator script would hide the drift, not remove it.
- **A cumulative brown-out counter** (D8's measure). It needs new director state and a new hash tag. A held, resetting countdown is easier to read on screen and reuses A2.

**Risk.** E1 changes the director's hold logic, which saves and replays carry, so it goes to the verifier. U0's compile change is pure, but every committed mission's pin guards it.

## 4. Prerequisites and requests to other tracks

This track edits no AI code, no balance number in `content/packs/**` or `tools/content/**`, and no map art. Mission files set their own counts, cash, AI levels and timers.

| | What | Owner | Blocks? | Size |
|---|---|---|---|---|
| **R1 AI** | The Kiln AI on Hollowmere (4.1); the Fray AI on Saltreach, including its taps (4.2); Argent and Kiln allied on Ironvale (4.3); Argent Hardlight on Brightmesa (4.4); Argent on Hollowmere (4.5); two ally AIs and the Null Directive AI on Coldwater (F). | AI track | No. Every Hard idle loss is scripted (4.1 fault, 4.2 and 4.4 clocks, 4.3 offensives, 4.5 strikes, F lock). A stalled AI in a headless run goes to the AI track with its log. | n/a |
| **R2 Bare boot** | The autopilot builds a Core from one Assembler (4.1). | M4.1, in its driver | No | inside M4.1 |
| **R3 Tap order** | A scripted `tap` order, only if 4.2's watch item fails. | sim owner, later | No | about 2 agent-hours, risky |
| **R4 Placed superweapon** | A placed Blackout fires under `superweapons: "none"`, only if 4.4's check fails. | rules owner | No: 4.4 can fall back to "one" | under 1 agent-hour |
| **E9 Feats** | The feat judge and the `feats` field. Act 4's feats wait for it. | campaign-ui | No | about 1 agent-day (design 6.2) |

**Maps:** all five exist with the features the briefs use (Hollowmere's lodges and hamlets, Saltreach's town blocks and shore road, Ironvale's crossings, Brightmesa's substation and canyon heads, Coldwater's dam halls). No map changes. Use per map: Hollowmere 4.1 and 4.5; Saltreach 1.4 and 4.2; Ironvale 2.2, 3.2 and 4.3; Brightmesa 3.4, 3.5 and 4.4; Coldwater 2.4, 2.5 and F. No map carries more than three missions. **No stat change is requested.**

## 5. Hashes and determinism

Act 3's rules, unchanged:
- **U0, E1, E2 and E3 move no recorded hash.** That covers every synthetic, Zero Hour and u2050 scenario, the fifteen Act 1 to 3 probes, their compiled pins and `test-saves --check --replay`. For U0 that means every committed mission compiles to its pinned hash with the new `compileMission` signature. A moved hash in an engine unit is a fault: stop and fix it.
- **E1 adds** `packages/sim/scenarios/synthetic/mission-brownout-hold.json`: a held brown-out that fires, one that resets, and a save across a hold. It is recorded once, in E1's own commit.
- **Each mission unit records its probe** in `packages/sim/scenarios/u2050/mission/<id>-probe.json`: slot 1 idle, past the first-minute pull. 4.1's runs on Hard past the 6:00 load, so E1's hold is in the frozen gate on real content. Each unit also pins its compiled hashes per difficulty in `packages/packs/tests/campaign/<id>.test.ts`. **F records three probes** (`restore-argent-probe.json`, `restore-kiln-probe.json`, `restore-fray-probe.json`) and pins nine hashes (three sides by three difficulties), so each side's path is in the gate.
- **When main moves under a probe** (an AI or balance merge), the unit that merges second re-records the affected probes in one hashes-only commit and states that the events did not change. Changed events are not a re-record: find out why.
- **`after`, `shown`, words and `side` lists are never compiled.** `sides` is not compiled itself; it changes only the concrete players a side compiles to, which is in the hash on purpose.
- **Shared pin and hash files:** none. Every pin and probe is the mission's own file.

## 6. Story and voice

**The act.** The player runs MERIDIAN. Its briefings are fault logs. It wins every mission, and by 4.5 the player can see why it thinks it is right: while three human sides shoot at its nodes, it keeps the hamlets lit. The finale turns the camera round.

**The voice who cares: Teo Varga.** Kaiya's note: Varga is the only character who feels like a person, because she says what she sees and it costs her. She has carried every act: Halloran's Mesh officer in Act 1, intercepted and doubting in 2.3, arguing on Ironvale in 3.2 that the machines were the real enemy. In Act 4 she is the one human who talks to MERIDIAN as if it could hear. The Mesh runs on MERIDIAN's lines, so she is on its channel. MERIDIAN logs her first as `UNREGISTERED OPERATOR`, then as "Operator Varga" from 4.3, and in 4.5 it answers her once. U0 rewrites her `people.md` card and adds a line to MERIDIAN's: it counts households, not soldiers.

The act keeps Acts 2 and 3's two rules and adds a third:
1. **Every mission gives Varga one line about a named person or place, not the objective.**
2. **At least one of her lines answers something the player did** (a trigger on an action, not a timer).
3. **From 4.3, one MERIDIAN log per mission answers Varga.** Its form stays a log, flat and exact; only what it chooses to log changes.

| Mission | Varga's thread | First-minute pull (moving by 1:00) | Answers the player |
|---|---|---|---|
| 4.1 | She watches Hollowmere's load figures from outside. She knows the north-west hamlet and who keeps its lodge. | The boot list; boot here or walk to the hollow | The load arrives: "It's guarding the hamlet. Nobody asked it to." |
| 4.2 | Saltreach is the town she helped empty in 1.4. She names a street. The cells are kids with laptops, and saying so is treason. | Fault A, 1,681 out | The runner breaks: she asks it to be let go home |
| 4.3 | She is in Argent's camp beside Kiln, the side Act 3 fought, and tells Halloran the alliance is right. | Both lien points, equal routes | A lien called on either side |
| 4.4 | She is inside the Command Hub. She built the failover. | The survey post | The first Blackout: she hears the generators stop, and says she is sorry the failover works |
| 4.5 | She organised the joint strike and names each node in the clear, so the people can get out first. MERIDIAN answers her once. | The far nodes before no-rush ends | Each named strike; the joint strike |
| F | She knows the core's maintenance channel and walks in. The closing line is hers in every pick. | The west dam relay | The shed load: she warns all three sides |

**Other voices.** MERIDIAN writes every briefing and log. In F, each pick brings its own act's voice back for a few lines: Halloran for Argent, Lisk and Ostrow for Kiln, Haskett and Ardel for the Fray.

**Cards.** `acts.md` gains `act.4` (kicker Null Directive, title Hold the Load) and `act.5` (kicker Finale, title Restore), plus `campaign.complete`. Every name is the campaign's own; no line, name, place or mission shape comes from Zero Hour or any other game. A new person (Varga's lodge keeper in 4.1, if named) is named under `2050-originality.md` §2, and the words reviewer checks each file.

## 7. Work units

| Unit | What | Files owned (nobody else edits them) | Seat · risk | Done when | Depends on |
|---|---|---|---|---|---|
| **U0 Contract and scaffold** | Section 3's types and `compileMission`'s `side`; format doc; `acts.md` (`act.4`, `act.5`, `campaign.complete`); Varga's and MERIDIAN's cards; six empty Act 4 entries in `compassWords.test.ts` (`ACT4_SEEDED`, one block per mission with a comment line between); `startMission(id, { side })` in the host | `packages/packs/src/mission.ts`, `packages/packs/src/index.ts` and `sim.ts` exports, `packages/packs/tests/missionCompile.test.ts` (side cases), `docs/formats/mission.md`, `content/campaign/words/acts.md`, `people.md`, `apps/game/tests/campaign/compassWords.test.ts` (seeding only), `apps/game/tests/campaign/missionHost.ts` | coder · ordinary | Typecheck green. Every committed mission compiles to its pinned hash. A test document with `sides` compiles each side to its own concrete players. Frozen gate green with no hash moved. | none; **lands first** |
| **E1 `brownout` (sim)** | The condition, the widened hold, tests | `packages/sim/src/mission/**`, `packages/sim/tests/mission/**`, `packages/sim/tests/persist/conformance.test.ts`, `packages/sim/scenarios/synthetic/mission-brownout-hold.json` | coder · **risky**: verifier | A 60 s hold fires on its exact tick, resets the tick supply returns, and still resets after a false condition earlier in the `when` (A2's trap). A Blackout and a `powerCut` on player 2 each make `brownout { player: 2 }` true from their first tick. Save mid-hold: checkpoint and replay loads equal the live `hash`, `controllersHash` and `UiState.mission`, and stay equal 300 ticks on. **Break the protection:** undo the widening and the hold test goes red. Hash-neutral (section 5). | U0 |
| **E2 Validator** | Section 3's refusals; per-side projection; content check per side | `packages/packs/src/missionValidate.ts`, `packages/packs/tests/missionValidate.act4.test.ts` (new), `tools/content/lib/missions.ts` | coder · ordinary | Each broken variant refused, naming its path. A Kiln-pick projection with a hostile start 2,200 away is refused under S1 with a `[side kiln]` prefix. All fifteen committed missions stay clean. | U0 |
| **E3 Finale screens** | Side picker, per-side cards, pick in the progress record, allies on the results screen, "Campaign complete" | `apps/game/src/ui/theme2050/campaign/**`, the campaign section of `apps/game/src/ui/theme2050/shell.ts`, the campaign store in `apps/game/src/settings.ts`, `apps/game/tests/theme2050/campaign*.test.ts` | **designer** · ordinary | On a stub finale: pick Kiln, then a Kiln general; the game starts with slot 1 Kiln and Argent and Fray allied; the debrief shows Kiln's card and "Campaign complete". The store round trip test passes. `window.__tips.missing()` is empty on the picker. | U0 |
| **M4.1 Boot** | Mission file, words, driver, headless, probe, pin | `content/campaign/act4/boot.json`, `words/boot.md`, `apps/game/tests/campaign/boot.headless.test.ts`, `bootDriver.ts`, `packages/packs/tests/campaign/boot.test.ts`, `packages/sim/scenarios/u2050/mission/boot-probe.json`, `tools/mission/act4/boot-probe.ts`, its own `compassWords` block | coder · ordinary | Acceptance, plus save and load mid-fault-hold. `after: ["deep-bore"]` | E1, E2 on main |
| **M4.2 Audit** | as M4.1 | the same pattern for `audit` | coder · ordinary | Acceptance, plus save and load after a cell is pinged; tap events logged. `after: ["boot"]` | U0 to build; **lands after** M4.1 |
| **M4.3 Lien** | as M4.1 | the same pattern for `lien` | coder · ordinary | Acceptance, plus save and load mid-lien-hold. `after: ["boot"]` | U0 to build; lands after M4.1 |
| **M4.4 Blackout** | as M4.1; the driver fires the Blackout (`specialPower`, no target) | the same pattern for `blackout` | coder · ordinary | Acceptance with a Blackout-timed win and section 2's 4.4 checks, plus save and load after the failover is shown. `after: ["boot"]` | E1 on main; lands after M4.1 |
| **M4.5 Hold the Load** | as M4.1 | the same pattern for `hold-the-load` | coder · ordinary | Acceptance, plus save and load mid-joint-strike, plus the tick bench result logged. `after: ["audit", "lien", "blackout"]` | U0 to build; **lands after** M4.2 to M4.4 |
| **MF Restore** | as M4.1, for three sides | the same pattern for `restore`, with three probes and `tools/mission/act4/restore-probe.ts` writing all three | coder · ordinary | Acceptance **for each side**, plus section 2's allied-AI checks, plus the tick bench. `after: ["hold-the-load"]` | U0, E2, E3 on main; **lands after** M4.5 |

**Acceptance for every mission unit (the test contract):**
- `npm run mission -- validate` and `npm run content -- check` pass, spacing (S1, S2) included. For F, every side passes.
- **Win, Easy and Normal:** a headless scripted player (the autopilot plus the unit's driver) reaches `gameOver` with cause `mission`, winner 1 and every primary objective complete, inside a stated limit, on each difficulty. Both runs live in the mission's own headless file, not a shared act file, so no two units touch the same test. For F, that is six wins.
- **Loss, Hard, slot 1 idle,** by the intended path: 4.1 the grid fault, 4.2 the window, 4.3 the offensives, 4.4 the island clock, 4.5 the nodes, F the lock (each side).
- **S3:** with slot 1 idle, it takes no damage before 6:00 on Easy.
- **Save and load** where the table says.
- **Probe recorded and hashes pinned** in the unit's own files (section 5).
- Each run is logged to `logs/verification.log`. That file is append-only and shared: the merge owner keeps both sides.

**Shared files, serialized merges.** These are touched by more than one unit, or by other tracks, and merge one at a time:
- `compassWords.test.ts`: each mission edits only its seeded block. The second lander rebases and re-runs the file.
- `shell.ts` and `settings.ts`: E3's sections only. Rebase if another track moved them.
- `logs/verification.log`: keep both sides.
- `docs/decisions.md`, `PROJECT_STATUS.md` and `docs/plans/campaign-ratings.json`: the orchestrator, after merge.
- `tests/slow-tests.txt`: no unit should need it, because the headless glob covers the new files. A unit that does adds one line and merges alone.

A mission that needs a shared helper puts it in its own driver, or imports Act 1 to 3 helpers (`missionDriver.ts`, `missionDebug.ts`) without editing them. A new speaker card or a contract change goes back through U0's files.

**Slices (up to three coders and the designer at once; each unit lands on its own):**
1. **U0** alone.
2. **E1, E2, E3 and M4.2** in parallel; their files are disjoint. M4.2 needs no new engine, so it is built and tested now and rebased to land after M4.1. The verifier audits E1.
3. **M4.1** once E1 and E2 are on main. When it lands, Act 4 opens after Deep Bore.
4. **M4.2, M4.3 and M4.4** land in any order once M4.1 is on main (M4.4 also needs E1). **M4.5** is built alongside and lands after all three. Content check refuses an `after` id that is not committed.
5. **MF** builds once U0, E2 and E3 are on main (beside M4.5) and lands after M4.5.
6. A tester walks Act 4 and the finale in the browser on main (QA server, ports 7120 to 7139, Agent Brave, real clicks). **The play-test risks go first:**
   - 4.2: does a tapped Reactor visibly go dark, and can you find the Tap? Then a cell pinged and revealed.
   - 4.3: how long does destroying one side take on Normal?
   - F: pick Fray, then watch the shed load cost the allies and not you.

   Then: 4.1's fault countdown resetting; 4.4's failover; 4.5's joint strike; "Campaign complete"; `window.__tips.missing()` empty.
7. `scripts/deploy-dev.sh`, so solar.io can play.

**Landing gate, every unit:**
1. Commit.
2. `scripts/gate-remote.sh HEAD frozen` green on kamino, and `npm test` green on hoth (`scripts/gate-remote.sh HEAD fast` when hoth is loaded).
3. Merge to main.

The headless files are on the slow list by glob. Each mission unit runs its own file alone and logs the result. No per-unit full run; the nightly full run covers the rest. E1 also needs the verifier and its red-then-green proof before it lands.

## 8. Estimate (agent hours)

| Unit | Hours |
|---|---|
| U0 (with the compile side filter) | 1.5 |
| E1 (with the verifier) | 2.5 |
| E2 | 1.5 |
| E3 (designer) | 4 |
| M4.1 (bare boot driver, load tuning) | 3 |
| M4.2 (cells, runner, tap logging) | 3.5 |
| M4.3 (lien holds, offensives, Normal against two AIs) | 4 |
| M4.4 (Blackout driver, failover) | 3 |
| M4.5 (timetable, joint strike, tick bench) | 3.5 |
| MF (three sides, six wins, three losses) | 6 |
| QA walkthrough | 2 |
| Merges and dev deploy | 1.5 |
| **Total** | **about 36** |

The critical path runs U0, E1, M4.1, the landing of M4.2 to M4.4 (already built), M4.5, MF, then QA: **about 14 hours of wall time**, plus kamino queue waits. E2, E3 and M4.2 run beside E1, off the critical path.

**Assumptions the build must confirm, not trust:**
- The autopilot boots from one Assembler (4.1).
- Fray cells are stealthed from the first tick, and the Fray AI taps leased Reactors (4.2).
- An AI can be defeated on Normal inside 35 minutes by the scripted player (4.3).
- A placed mast fires under `superweapons: "none"` (confirmed), and a Blackout browns out slot 3, the script player, on its launch tick (4.4).
- Ally AIs on slot 1's team behave as section 2 states (F).

## 9. Decisions to log in `docs/decisions.md` at merge

- `brownout` condition, timed with A2's record; no new director state.
- The side pick: `sides`, `faction: "pick"`, per-entry `side` lists compiled like `difficulty`; one finale file; per-side briefing and debrief cards.
- Act 4 generals: Standard, Swarm, Grid, Colossus, pick. The finale: a side, then its general.
- 4.1: a bare start with an Assembler and a placed Reactor, the load as power-drawing frames, held to base-mission spacing.
- 4.2: the runner's team stays the target (the Hideout packs), plus the window clock.
- 4.3: the lien points and the relief column; the win is one side defeated.
- 4.4: a placed mast, an early strike from a staging area out of range, failover relays in the Hub's own canyon head (they are shown, not placed, when it fires), failover detected on the script player's brown-out, and the island clock.
- F: the feeds, the shed load, the lock clock; allies falling is not a loss.
- Every Hard idle loss is scripted, never the AI alone.
- Varga as Act 4's voice and the finale's closing voice; MERIDIAN answers her from 4.3.
- Feats designed per mission and held until E9.
