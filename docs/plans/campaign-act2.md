# Campaign: build plan for Act 2 (missions 2.1 to 2.5)

Dec 20, 2026 · build plan for design phase C3, Act 2 (Fray, "Scrap and Signal") · design: `docs/plans/campaign-2050.md` (4.1 table, section 5 rows) · lifts and engine additions: `docs/plans/campaign-rework.md` (1.1 spacing standard, 3 for 2.2 and 2.4, 4 for A5 to A7, 5 for the build pattern this plan follows) · Act 1 build: `docs/plans/campaign-act1.md` · format: `docs/formats/mission.md` · originality: `docs/plans/2050-originality.md` §2 · code read at `f30618257`.

**Recommendation: ready to implement, with two missions gated on the act2-ai track.** The act needs five small, pure engine additions and no new system: A6 and A7 from the rework, a build deny list for the player (the E4 piece that 2.1 cannot do without), a `template` filter on `areaHas`, and an `atLeast` condition. A ring on the ground for areas a mission marks as shown is a client-only addition, needed because 2.2's ratings note says detection must be visible. A5 (objects placed later) is not needed in Act 2 and stays with Act 3. One contract unit lands first, then three engine units in parallel, then 2.2, 2.3 and 2.4 in parallel, then 2.1 and 2.5 when their prerequisites are on main.

**Prerequisite blockers (act2-ai track):**
- **P1, for 2.1.** Today a Jack cannot steal a Kiln vehicle at all. The Jack's Override takes only objects of kind `machine` (`objects.json`, `ab.JackJackOverride.1`, `requireKinds: ["machine"]`), and no Kiln object has that kind. The machine kind belongs to the Null Directive's robots and Argent's drones. A turned object also goes back after 30 seconds (`combat/override.ts` `end`). As things stand, 2.1 has no army source. Section 4 sets out what P1 must deliver.
- **P2, for 2.5.** Contagion against a Null Directive base, and the Null Directive AI building and defending a base on Coldwater Basin against a Fray player. Contagion touches no structure (`combat/contagion.ts`: units of kind `vehicle` or `machine` only), so the Core always falls to the army. Contagion's job is to break the frames that guard it.

**Only solar.io can decide: nothing now.** Three calls made here, each noted where it applies: Haskett is Act 2's voice (section 6); Haskett's cell in 2.5 is a script ally, not an AI; and if P1 is late, 2.2 to 2.5 go to dev first and 2.1 follows (section 7).

## 1. Where the design meets the code

| # | The design says | The code says (at `f30618257`) | This plan |
|---|---|---|---|
| 1 | 2.1: "steal Kiln machines to build the army" | A Jack's Override needs kind `machine`, which no Kiln template has, and it lasts 30 s, then reverts (`override.ts:113-123`). Turning the object back lives in the ledger, which is sim code the act2-ai track owns. | P1 (section 4). The mission doesn't patch it. |
| 2 | 2.1: "start with no factory" (E4) | There is no per-player tech list. `canBuild` (`commands/availability.ts:184`) checks only `buildable`, prerequisites and `canBuildMoreOfType`. The one mission-wide refusal is `noSuperweapons` (`:176`). | **D1, a deny list** on the human player: `deny?: string[]` (template ids). `canBuild` refuses a denied template for slot 1 with `notBuildable`, only when `world.missionSpec` names one. This is cheaper than a full allow list, and it touches only the player's builds, never the AI's. 2.1 denies `u2050.ChopShop`, so the Workshop and the Hailstorm cannot follow either. |
| 3 | 2.1 and 2.4 count what the player took | `owns` counts by template only (`conditions.ts:93`). Mission objects must belong to a slot (`missionValidate.ts:228`). | **A6** as specified in rework 4 (neutral `owner: 0` objects; `owns { team }` counts the team members the player owns now). 2.1 uses it for "a vehicle from this motor pool is yours", 2.4 for the dam-hall nodes. |
| 4 | 2.4: hold three halls for 3:00 | Timed holds exist for `areaHas` only (`director.ts:149-192`, record tag `0x68`). | **A7** as specified in rework 4: `timedArea` widens to `owns`. The record, its bytes and its checkpoint field stay as they are, so Pine Recon's bytes do not move. |
| 5 | 2.3: "rebuild in a new pocket" | `areaHas` counts every live object of a player in the circle (`conditions.ts:73-86`), so a walking soldier counts the same as an unpacked Hideout. Packing swaps the object id (`override.ts` `follow`), so team membership cannot follow the Hideout either. | **A8, `areaHas.template`** (optional; counts only that template). Pure and stateless. |
| 6 | 2.2: hit enough of the trains; 2.1: raid three of five pools | There is no counting condition. `any` is "at least one". | **A9, `atLeast { count, of }`**: true when `count` or more of the inner conditions hold. Pure and stateless. A timed condition inside it is refused, as inside `any`. Act 3's 3.2 (any three crossings) reuses it. |
| 7 | 2.2: "detectors with their ranges shown on screen" (ratings 2.2: "that UI is needed before this works") | The client draws mission pings only on the radar (`ui/minimap.ts:290`, `app.ts:3520`). Nothing draws in the world. | **R1, shown areas**: `areas[].shown?: true` in the document, which is **not compiled** (like `after`), so no hash ever sees it. The client draws a ground ring for each shown area. 2.2 sets each signal tower's area radius to the tower's detection range. |
| 8 | 2.5: "kill its Core" | The Core is the Null Directive AI's start building (kinds `structure`, `commandCenter`), and Assemblers can rebuild one. | The win is `not owns { player: 2, template: "u2050.Core", count: 1 }`. The trigger fires once, on the first Core's death. |
| 9 | The board shows Act 2 | The board, locks, `finaleOf` and "Act n complete" are generic (`campaign/model.ts:152-236`, `run.ts:184`). The content globs read `act*/` (`content.ts`). Only `acts.md` lacks an `act.2` card. | No screen code. The tests that hard-code Act 1 change in U0: `missionHost.ts:111` reads `act1/`; `mission.test.ts:30` lists the five Act 1 files exactly; `tests/slow-tests.txt` names each headless file. |
| 10 | Generals: Standard first, then the act's three, then pick | Fray generals give up: Wreckers gives up Ark and Mire; Ghost Cell gives up Sling and Magpie; Sky Rats gives up Rattler and Trojan (`content/help/u2050/factions/fray.md`). | **2.1 Standard, 2.2 Ghost Cell (stealth), 2.3 Sky Rats (Gnats scout pockets), 2.4 Wreckers (the War Rig takes the third hall), 2.5 pick.** No mission needs a unit its general gives up. |

All five sim additions follow Act 1's rule: **present only when used**. A field left out of a document compiles as before, a stateless condition writes no byte, and A7 reuses A2's record unchanged.

## 2. The missions

Content briefs. The content coder places the areas (the validator checks passability, bounds and spacing; a point may move up to 150), picks the templates, and tunes counts and timers until the headless tests pass. Files: `content/campaign/act2/<id>.json` and `content/campaign/words/<id>.md`. The default difficulty is Easy. The board: 2.1, then 2.2 to 2.4 in any order, then 2.5. Spacing: rework 1.1 (6,000 maps: S1 3,800, S2 1,800 with a base and 1,200 without; 4,800 maps: 3,200 and 1,500; 3,200 maps: 2,400 and 1,200). Every AI's `noRushMinutes` is at least 6.

**2.1 Five Fingers (`five-fingers`), Marrowdyke, Standard. Base with theft.**
- **Players and spacing.** Fray at start 3 (4000,4000), among the wrecks of the relay site Argent broke in 1.5: placed `u2050.Wreck` objects give the first scrap. Kiln AI at start 1 (800,800), the old Argent harbour, 4,525 away (S1). A Kiln script player, "Kiln Motor Pool" (`colorOf` 2), holds five motor pools: the **fingers**, teams `finger1` to `finger5`, each two to four vehicles (Hauler, Ram, Thresher; the set is fixed by P1) and a light guard. Suggested places: the south War Factory (2400,3540) at 1,665; the east dock (3600,1950) at 2,089; the west dock (1200,2850) at 3,027; the north War Factory (2400,1260) at 3,173; and the last under Kiln's own guns (1950,920). The first four are at least 1,500 away (S2). The player denies `u2050.ChopShop`. The Camp still makes Jacks and Partisans.
- **First minute.** At 0:15 Haskett points at `finger1`: "There's a Kiln hauler at the south yard with its engine running and one bored guard." He adds one line about whose food it carries (section 6). The camera pans to it. The starting Jacks reach it at about 1:00.
- **Rule.** A stolen vehicle is yours to keep (P1). `fingers` (primary): own a vehicle from three of the five pools, written as `atLeast 3 of owns { player: 1, team: fingerN, count: 1 }` (A6, A9). **Fallback, so a failed theft never leaves the player unable to win:** a Kiln resupply column refills each emptied pool on a shown timetable (`spawnTeam` into the same team id), and the neutral War Factories can still be captured.
- **Twist.** When `fingers` completes, Lisk notices. A Kiln recovery column, with a detector so the Jacks' stealth fails near it, is announced 30 s ahead with a camera pan. It comes out of the Kiln gate (at least 1,500 from the start) to take its trucks back. `break` opens: destroy the Kiln base.
- **Win** slot 2 defeated. **Loss** slot 1 defeated.

**2.2 Rail Ghosts (`rail-ghosts`), Ironvale Yards, Ghost Cell. Timetable raid, no base.** As rework 3, with these build notes:
- **Players and spacing.** `base: "none"`. The strike group (Jacks, Partisans, Barbs, Ticks, one Snoop) and a Caravan drop at start 1 (3000,800). There is no Kiln AI, so nothing roaming detects before 10:00, as the design requires. One Kiln script player runs the trains, the signal towers and the garrisons. Trains are Hauler columns, each its own team (`train1`…), sent `via` the rail bed's areas; the content coder may generate the legs with a script and commit its output, as Lift did. Each tower stands in a **shown** area whose radius equals its detection range (R1). Every placed hostile and every spawn point is at least 1,200 and twice its weapon range from the drop (S2).
- **After playtest (2026-12-22).** The "trains" are road convoys and the words say so. The objective panel counts them (`tally`). On Easy and Normal the first leaves at 2:15, the twist comes 45 s later than below, and a convoy counts as wrecked with one truck away (`teamDestroyed.left`). Hard keeps the times below.
- **First minute.** The departure board shows the first train leaving at 1:30. Ardel: "First one's haulers only. Take it in the cutting before the tower." The camera pans to the cutting, which is outside every ring.
- **Win:** `atLeast N of teamDestroyed(trainK)` (A9), N by difficulty, before the last departure's timer. **Loss:** the strike group and the Caravan destroyed (`teamDestroyed`), or the timetable ends short.
- **Twist** at 10:00: the armoured detector train, announced.
- **Confirm in the build:** a placed `u2050.Caravan` unpacks into a Cache. If it cannot (it never had a "packed from"), place a Cache, and the driver packs it at 0:00.

**2.3 Burned Out (`burned-out`), Hollow Pines, Sky Rats. Relocate.**
- **Players and spacing.** Fray at start 1 (720,720) with a Hideout, a Camp and a small army. The Kiln AI is at start 2 (2480,2480), 2,489 away (S1 2,400). Argent is a script player that hunts on a timetable: Kites spot first, then Warden squads. Every spawn is at least 1,200 from the start.
- **The noose.** A shown timer, "Noose closes" (16:00 Easy, 15:00 Normal, 14:00 Hard). At its end both hunters converge on the old clearing.
- **Two shown pockets** (R1), each with its own dock. The coder places them; they must be reached by a road and lie at least 1,200 from the Kiln start.
- **First minute.** At 0:45 an Argent Kite crosses the clearing. Haskett: "They've seen the smoke." He names the yard he is about to lose. The camera pans to both pockets.
- **Win:** a Hideout stands in either pocket for 60 s, written as `areaHas { player: 1, template: "u2050.Hideout", area, count: 1, forSeconds: 60, timer }` (A8 with A2's hold, shown). **Loss:** the noose runs out with no Hideout settled, or slot 1 defeated.
- **Twist.** The first time the Hideout packs (`owns` a Caravan and no Hideout), Argent's air sweeps toward the nearer pocket. It is announced 30 s ahead, and Varga is heard on the intercepted channel. Keep going and fight there, or turn for the farther pocket.
- **Decision.** Which pocket, and what to sacrifice as the rearguard.

**2.4 Turbine Hall (`turbine-hall`), Coldwater Basin, Wreckers. Capture and hold.** As rework 3:
- Fray at start 1; Argent and Kiln AIs at starts 3 and 5 (3,811).
- Six dam-hall nodes: neutral `u2050.obj.SolarTower` objects (`owner: 0`), team `halls` (A6), each in a shown area (R1). The two halls by the player's valley lie at about 1,130 and 1,280.
- **Win:** `owns { player: 1, team: "halls", count: 3, forSeconds: 180, timer: "hold" }` (A7).
- **Twist.** On the first hold, repair crews come out of starts 2 and 6, announced 30 s ahead.
- **First minute.** At 0:15 Haskett: "Hall two's node is still warm. Someone left the door open." The camera pans to the nearer free hall. A Partisan captures it in 6 s, at about 1:00.
- **Loss:** slot 1 defeated.
- **Watch:** whether the AIs take halls themselves. If they never do, the third hall is too easy. If they do, the hold may never start. Tune with guards and no-rush, not AI code.

**2.5 Contagion (`contagion`), Coldwater Basin, pick. Decapitation.**
- **Players and spacing.** Fray at start 1 (3000,800). The Null Directive AI is at start 4 (3000,5200), 4,400 away (S1). Haskett's cell is a **script ally** (team 1, own colour) at start 6 (4905,1900): a placed Hideout, a Camp and two defences. It is a script player, not an AI, so an allied AI can never kill the Core for the player, and the mission depends on one AI, not two. Superweapons are on. The Hailstorm is the lesson, and both sides may build one superweapon (the one-per-player rule).
- **First minute.** At 0:20 a machine crew starts laying a relay at the inner hall (1987,2611), 2,075 away (S2 1,800). The optional objective `relay` opens: "cut it before it powers the valley's guns." The camera pans to it. It is a reason to move out at once.
- **Script pressure that does not depend on the AI.** Machine strike waves hit the player on a timetable from 8:00 (Easy) and come up the valley mouths. Because of them, a Hard idle player loses even if P2's AI plays passively.
- **Twist.** When the player's Hailstorm finishes (`owns` it), MERIDIAN logs the source as a fault. The next strike, announced 45 s ahead, goes at Haskett's cell instead. The optional objective `cell` asks the player to keep Haskett's Hideout standing for 3:00.
- **Decision.** Defend the cell, or use the window while the strike is away to fire Contagion on the Core's guard and go in.
- **Win:** the Core destroyed (section 1, row 8). A closing say line differs when `cell` failed. **Loss:** slot 1 defeated.

## 3. Engine and contract (what U0 pins and E1 to E3 build)

**Document** (`gen.mission/0`; every field optional and absent when unused):
- human `deny?: string[]` (D1);
- `objects[].owner` may be `0` (A6);
- `owns` takes exactly one of `template` and `team`, plus optional `forSeconds` and `timer` at the top level (A6, A7);
- `areaHas.template?` (A8);
- `{ type: 'atLeast'; count: number; of: Condition[] }` (A9);
- `areas[].shown?: true` (R1, never compiled).

**Sim and validator rules:**
- D1 is checked in `canBuild` behind `world.missionSpec`, for slot 1 only.
- A6 and A7 are exactly as in rework 4, and A7 must pass A2's tests again for `owns`: the exact tick, the reset, a hold listed after a false condition, and a save mid-hold.
- A8 and A9 are pure.
- The spacing check ignores `owner: 0`.
- The validator refuses:
  - a deny entry that is not a template;
  - `deny` on a player who is not human;
  - `owns` with both or neither of `template` and `team`;
  - a timed condition inside `atLeast`;
  - `atLeast.count` outside 1 to the list's length;
  - `template` on an `areaHas` with `team`;
  - `shown` that is not `true`.

**Risk.** D1 sits on the build hot path that every player and the AI use, so it is guarded first by `missionSpec === undefined`. A7 changes the director's record. Both go to the verifier.

## 4. Prerequisites from the act2-ai track

This track never edits AI or sim code outside `packages/sim/src/mission/**` and the D1 guard in `availability.ts`, and never edits a balance number in `content/packs/**` or `tools/content/**`. Mission files set their own counts, cash and timers. That is mission tuning, not balance.

| | What the mission needs on main | How the unit proceeds before it lands | Gate |
|---|---|---|---|
| **P1 → 2.1** | (1) A Jack's Override, or a new Fray steal, takes each Kiln vehicle the fingers hold (Hauler, Ram, Thresher at least). (2) A taken vehicle stays slot 1's until it dies, at least inside a mission. (3) It then shows in `world.objectsOf(1)`, so `owns { team }` counts it. **If act2-ai makes the keep a mission-only switch**, the field goes into `packages/packs/src/mission.ts` through this track's contract (U0's file), not theirs, and only then. | M2.1 builds the file, words, validator pass, compile pin, probe, Hard idle loss and S3 check. It adds a **script-proof win** that hands the pool vehicles to slot 1 with `debug.spawn` (`missionDebug.ts`). That proves the triggers, not winnability. It is ordered last and **does not land on main before P1**, so main never carries an Act 2 opener nobody can win. | On main with P1: the **Jack-driven** Easy win passes (the driver issues `specialPower` with the Jack's ability on a pool vehicle). A stolen vehicle is still slot 1's 5 minutes later. Logged with the P1 SHA. |
| **P2 → 2.5** | (1) Contagion from a Fray Hailstorm reliably crashes and damages the Null Directive's guard in the target area (built; act2-ai confirms it on Coldwater). (2) The Null Directive AI on Coldwater Basin builds, expands and defends its base without stalling against a Fray opponent at Easy, Normal and Hard. | M2.5 builds against main's current AI. The scripted strike waves keep the loss path off the AI. The headless tests run now and run again when P2 lands. It is ordered last anyway: its `after` needs 2.2 to 2.4 on main. | On main with P2: the Easy win (the driver builds the Hailstorm, fires Contagion on the Core's guard, the army kills the Core inside 30 minutes) and the Hard idle loss both pass. The probe is re-recorded once, after P2. |

**Hash crossings with act2-ai** are covered in section 5.

## 5. Hashes and determinism

Act 1 had these rules: new bytes only when used; each mission's probe re-recorded only in its own commit, with the event log compared against the old one; compiled hashes pinned in a test; and after a main merge that changed AI or sim behaviour, a "hashes only, events unchanged" re-record commit (`363eb0c31`, `473af0b60`, `98e890ab6`). Act 2 keeps them:

- **U0, E1, E2, E3 move no recorded hash.** That covers every synthetic, Zero Hour and u2050 scenario, the five Act 1 probes, the Act 1 compiled pins (`missionCompile.test.ts`) and `test-saves --check --replay`. A moved hash in an engine unit is a fault. Stop and fix it.
- **Each mission unit** records its own `packages/sim/scenarios/u2050/mission/<id>-probe.json` (to its first signature beat: the first steal, the first departure, the first pack, the first capture, the relay crew) and pins its own compiled hashes in its own test file.
- **When main moves under a probe** (act2-ai's AI or Jack work, a balance slice), the unit that merges second re-records the affected probes in one hashes-only commit and states that the events did not change. If the events changed, it is not a re-record: find out why. act2-ai's own merges re-record any Act 1 or Act 2 probe they move, as the Kiln slices did with `ford-probe`.
- **`after` and `shown` are never compiled.** Flipping 2.2 to 2.4's `after` (section 7) moves no hash.

## 6. Story and voice

**The voice who cares: Old Haskett.** He is already in `people.md` and has never spoken. A tester's note (12/20): Varga is the only one who feels like a person, because she says what she sees and it costs her something. Ardel is wry and leads, which gives her no room to care out loud, so she stays the commander's voice. Haskett gets the warmth:
- He has patched the Marches' lines for forty years.
- He kept a ward at Marrowdyke lit through Act 1's brown-out on stolen power.
- He thinks of the grid as a neighbour that kept its promise, and Act 2 is him finding out it didn't.

U0 rewrites his `people.md` card. The style rules for the words:
1. **Every mission gives Haskett one line about a named person or place, not the objective.**
2. **At least one of his lines answers something the player did** (a trigger on the player's action, not a timer).

| Mission | Haskett's thread | First-minute pull (by 1:00 the player is moving somewhere) |
|---|---|---|
| 2.1 | The Saltreach evacuees from 1.4 are in tents on the salt pans with no power. Kiln's trucks carry their food. | 0:15: an idling Kiln hauler at the south yard, camera pan. The Jacks arrive at about 1:00. |
| 2.2 | The crates on the trains are relay parts with no maker's mark. He knows every maker in the Marches. | The departure board: the first train at 1:30. Ardel names the cutting outside the towers' rings. |
| 2.3 | The clearing is his yard. He stays to load the last Caravan and says what he is leaving. | 0:45: an Argent Kite over the clearing. Both pockets are shown. |
| 2.4 | He worked these halls as a young man. When the crews come: "They're not repairing it. They're replacing us." | 0:15: the near hall's node is free. A Partisan takes it in 6 s. |
| 2.5 | His cell is the one MERIDIAN turns on. The closing line differs if the player let it fall. | 0:20: a machine crew laying a relay at the inner hall, with an optional objective. |

**Continuity:**
- Varga is heard on Argent's intercepted channel in 2.3 and 2.4. She is hunting the Fray and slowly working out that they are right, so the player hears the person they liked from the other side.
- Lisk speaks for Kiln in 2.1 and 2.2.
- MERIDIAN's fault logs give the turns in 2.4 and 2.5.
- The act ends as the design says (3.1): the Fray prove what the machines are and pay for it, and nobody believes them, which sets up Act 3.

**Originality.** Every name here is the campaign's own (`2050-originality.md` §2). No line, name, place or mission shape is taken from Zero Hour or any other game. The words reviewer checks each words file against that section.

## 7. Work units

| Unit | What | Files owned (nobody else edits them) | Seat · risk | Done when | Depends on |
|---|---|---|---|---|---|
| **U0 Contract and scaffold** | Section 3 types. Format doc. `missionHost.missionDoc` finds any act. `mission.test.ts` checks the five Act 1 files exactly plus every other committed file. The slow list takes `apps/game/tests/campaign/*.headless.test.ts` as one glob. `acts.md` gets `act.2`. `people.md` gets Haskett's card. | `packages/packs/src/mission.ts`, `packages/packs/src/index.ts` and `sim.ts` exports, `docs/formats/mission.md`, `apps/game/tests/campaign/missionHost.ts`, the enumerations in `packages/packs/tests/mission.test.ts`, `tests/slow-tests.txt`, `content/campaign/words/acts.md`, `people.md` | coder · ordinary | Typecheck green. Act 1 compiled pins and probes unchanged. Frozen gate green. | none; **lands first** |
| **E1 mission-sim** | D1, A6, A7, A8, A9 in the sim, with tests | `packages/sim/src/mission/**`, the D1 guard in `packages/sim/src/commands/availability.ts`, `packages/sim/tests/mission/**`, `packages/sim/tests/persist/conformance.test.ts`, `packages/sim/scenarios/synthetic/mission-*.json` | coder · **risky**: verifier | Each addition true and false on hand-built state. A7 repeats A2's four tests. D1: a denied build is refused for slot 1, while the same build by an AI slot and in a non-mission world is unchanged. **Break the protection:** remove the D1 guard and watch its test go red. **Mutation:** drop a hold from the checkpoint and the restore hash fails. Hash-neutral (section 5). | U0 |
| **E2 validator** | Section 3 refusals. Owner 0 skipped by spacing. | `packages/packs/src/missionValidate.ts`, `packages/packs/tests/missionValidate.act2.test.ts` (new), `tools/content/lib/missions.ts` if needed | coder · ordinary | Each broken variant refused with its path. Act 1 files still clean. | U0 |
| **E3 shown areas** | R1: a ground ring, and its radar ring, for each `shown` area of the running mission, read from the document | `apps/game/src/ui/theme2050/campaign/**` (ring model), the render hook it needs (`apps/game/src/render/`, one new file plus wiring), `apps/game/tests/theme2050/campaignAreas.test.ts` (new) | designer · ordinary | A test mission's shown rings are drawn at the right place and size, and hidden areas are not. Screenshot reviewed. | U0 |
| **M2.2 Rail Ghosts** | Mission file, words, trains (generated legs allowed), driver, headless, probe, pin | `content/campaign/act2/rail-ghosts.json`, `words/rail-ghosts.md`, `apps/game/tests/campaign/rail-ghosts.headless.test.ts`, `railGhostsDriver.ts`, `packages/packs/tests/campaign/rail-ghosts.test.ts`, `packages/sim/scenarios/u2050/mission/rail-ghosts-probe.json`, any generator under `tools/mission/act2/` | coder · ordinary | Acceptance (below) | E1, E2 (headless); E3 before QA |
| **M2.3 Burned Out** | as M2.2 | the same pattern for `burned-out` | coder · ordinary | Acceptance | E1, E2 |
| **M2.4 Turbine Hall** | as M2.2 | the same pattern for `turbine-hall` | coder · ordinary | Acceptance, plus save and load mid-hold | E1, E2 |
| **M2.1 Five Fingers** | as M2.2, plus the `after` flip: sets 2.2 to 2.4's `after` from `["dark-harbour"]` to `["five-fingers"]` | the same pattern for `five-fingers`, plus the `after` line in the three files above | coder · ordinary | Acceptance with the Jack-driven win (section 4, P1 gate) | E1, E2, **P1 on main** |
| **M2.5 Contagion** | as M2.2; `after: ["rail-ghosts","burned-out","turbine-hall"]` | the same pattern for `contagion` | coder · ordinary | Acceptance with the P2 gate | E1, E2, M2.2 to M2.4 on main, **P2 on main** |

**Acceptance for every mission unit:**
- `npm run mission -- validate` and `npm run content -- check` pass, spacing (S1, S2) included.
- **Win:** a headless scripted player (the autopilot plus a driver for base missions, a driver alone for 2.2) on Easy reaches `gameOver` with cause `mission`, winner 1 and every primary objective complete, inside a stated limit.
- **Loss:** on Hard with slot 1 idle, the mission ends lost by its intended path (2.1 base lost; 2.2 timetable or strike group; 2.3 the noose; 2.4 base lost; 2.5 base lost to the strike waves).
- **S3:** while idle, slot 1 takes no damage before 6:00 on Easy (2:00 for 2.2).
- **Save and load** for the missions with new state (2.4 mid-hold; 2.1 after a steal): the checkpoint load and the replay load equal the live game's `hash`, `controllersHash` and `UiState.mission`, and stay equal for 300 more ticks.
- The probe is recorded and the compiled hashes are pinned in the unit's own test.
- Each run is logged to `logs/verification.log`.

**Parallel groups (up to three coders):**
1. **U0** alone.
2. **E1, E2, E3** in parallel. Their files are disjoint.
3. **M2.2, M2.3, M2.4** in parallel once E1 and E2 are on main. Each owns only its own files. 2.2 to 2.4 ship with `after: ["dark-harbour"]`, so each lands without 2.1. The verifier audits E1 while group 3 runs.
4. **M2.1** as soon as P1 is on main, and **M2.5** once P2 and group 3 are on main. These two can run in parallel.
5. A tester walks Act 2 in the browser on main (QA server, ports 7120 to 7139, Agent Brave, real clicks). The walk covers the board's locks and unlocks, and each mission's signature moment:
   - 2.1: a stolen hauler, then the recovery column;
   - 2.2: a ring on the ground, then the armoured train;
   - 2.3: packing, then the settle countdown;
   - 2.4: the hold countdown resetting;
   - 2.5: Contagion fired, then the strike turning on the cell.

   Then "Act 2 complete", and `window.__tips.missing()` empty.
6. `./deploy-dev.sh`, so solar.io can play.

**If P1 is late** (the call made here): run steps 5 and 6 with 2.2 to 2.5 (2.2 to 2.4 open after Dark Harbour). When M2.1 lands, deploy again; its `after` flip puts 2.1 first. No hash moves either way.

**Shared files.** U0 makes every edit to a file the missions share. A mission unit that needs a shared helper puts it in its own driver file or imports one of Act 1's (`missionDriver.ts`, `landfallDriver.ts`) without editing it. A mission that needs a contract change sends it back through U0's files, and E1's owner makes the change.

**Landing gate, every unit:**
1. Commit.
2. `scripts/gate-remote.sh HEAD frozen` green on kamino, and `npm test` green on hoth.
3. Merge to main.

The headless files are on the slow list, outside frozen and fast, so each mission unit runs its own file by itself and logs the result. The nightly full run on main covers the rest. E1 also needs the verifier and its red-then-green proofs before it lands.

## 8. Estimate (agent hours)

| Unit | Hours |
|---|---|
| U0 | 0.75 |
| E1 (with the verifier) | 2.5 |
| E2 | 1 |
| E3 | 1.5 |
| M2.2 (generated train legs, the most triggers) | 3 |
| M2.3 (two hunters to tune) | 2.5 |
| M2.4 (two AIs, the hold) | 3 |
| M2.1 (after P1) | 2.5 |
| M2.5 (after P2; the longest runs) | 3 |
| QA walkthrough | 1.5 |
| Merges and dev deploy | 1 |
| **Total** | **about 22** |

Critical path without prerequisite waits: U0, E1, then the slowest of group 3, then M2.5, then QA. That is **about 10 hours of wall time** plus kamino queue waits. P1 and P2 set the real end date.

**Assumptions the build must confirm, not trust:**
- A placed Caravan unpacks (2.2).
- A Hideout packs and unpacks reliably under fire on Hollow Pines (2.3). A stuck pack is a sim bug for its owner, not a mission workaround.
- Haulers keep to the rail bed on `via` legs without jamming at the roundhouse (2.2).
- The AIs' own hall-taking on Coldwater does not stop the hold from ever starting (2.4).

## 9. Decisions to log in `docs/decisions.md` at merge

- D1: a deny list on the human player in place of the full E4 allow list.
- A8 (`areaHas.template`) and A9 (`atLeast`), both pure.
- A6 and A7 as specified in the rework.
- R1: shown areas, never compiled.
- The Act 2 general order (Standard, Ghost Cell, Sky Rats, Wreckers, pick).
- Haskett as Act 2's voice; Haskett's cell in 2.5 as a script ally.
- 2.2 to 2.4 open after Dark Harbour until 2.1 lands.
- A5 stays with Act 3.
