# Campaign: build plan for Act 3 (missions 3.1 to 3.5)

Dec 21, 2026 · build plan for design phase C3, Act 3 (Kiln, "Heat") · design: `docs/plans/campaign-2050.md` (4.1 table, section 5 rows, 6.1) · lifts and engine additions: `docs/plans/campaign-rework.md` (1.1 spacing standard, 2.4 for 3.3, 3 for 3.1, 3.2 and 3.4, 4 for A5) · model: `docs/plans/campaign-act2.md` · format: `docs/formats/mission.md` · originality: `docs/plans/2050-originality.md` §2 · code read at `b80f58b23`.

**Recommendation: ready to implement, no blockers.** Act 3 needs one engine addition: **A5, objects placed mid-mission** (`objects[].later` and a `placeObjects` action), which 3.2, 3.3 and 3.4 use and Act 2 deferred. Everything else the act asks for is already on main: timer loss (`timerDone`), area reached (`areaHas`), a named unit or structure that must live (`teamDestroyed` on a one-object team), neutral objects with `owns { team }` and timed holds (A6, A7), `atLeast`, the deny list, `standing`, shown rings. 3.1 Redcut and 3.5 Deep Bore need no engine work at all. One contract unit lands first, then the A5 sim and validator units in parallel with 3.1, then 3.2 to 3.4 in parallel, then 3.5.

**Calls made here that solar.io can overrule (none blocks the build):**
1. **3.2 Iron Tide becomes "three of the four crossings the machines hold", not "any three of six".** On Ironvale every start sits 1,100 from two crossings, and S2 puts the first hostile at least 1,800 from a base start (section 1, row 3). The two crossings by Kiln's yard are Kiln's own. The decision survives: at least one of the three must be a deep crossing at the enemy's door.
2. **3.5 Deep Bore is designed here.** The sources give only its table row. Section 2 fills it in: two charges, a hub in three pieces, strikes that come for the silo after the first bore.
3. **Mara Lisk is Act 3's voice who cares** (section 6). Ostrow stays the commander's voice.
4. **3.4's solar blocks use a stand-in template** until a killable neutral block exists (section 4, request R2).

**Play-test risks: 3.1 Redcut and 3.4 Firebreak** are the two missions likeliest to fall back to 3 stars once played (rework 6; ratings 3.1 and 3.4 are both low-confidence 4s). Each brief names what to watch, and the QA walk checks it first.

## 1. Where the design meets the code

| # | The design says | The code says (at `b80f58b23`) | This plan |
|---|---|---|---|
| 1 | 3.2 Sentinels at half time, 3.3 relays at each stop, 3.4 rebuilt blocks: structures placed mid-mission (rework A5) | Objects are placed only at the start (`mission/index.ts` `placeMission`). No `later`, no `placeObjects` anywhere in `packages/packs` or `packages/sim`. | **A5** (section 3). The only new sim work in the act. |
| 2 | 3.2 timer loss, 3.3 area reached, 3.5 "named unit must live" (design section 5) | All exist: `timerDone`, `areaHas` (with `team`, `template`, `forSeconds`), `teamDestroyed`, `standing { team }`, `not`, `atLeast` (`mission/conditions.ts`). `startTimer` restarts a running timer (`handlers.ts`). | Nothing new. 3.5's silo is a one-object team; its loss is `teamDestroyed`. |
| 3 | 3.2 "any three of the six crossings" | Ironvale's six crossings sit at the midpoints between neighbouring starts, each with a neutral cannon or drone tower (for example (2047,1350) by the cannon at (2105,1450)). Each start is about 1,100 from its two crossings, 2,910 from the next two and 3,966 from the far two. S2 for a base mission on a 6,000 map is 1,800. | The two crossings at Kiln's own yard start Kiln's. Win: **three of the other four**. Machine guards are units (S2), never structures placed at the start, which would need S1's 3,800. |
| 4 | 3.2 "the roundhouse relay switches on Sentinels" | A hostile structure placed at the start in a base mission must be 3,800 away (S1); the roundhouse is 2,200 from start 1. Rework 1.1 puts structures placed mid-mission under S2. | The relay (a machine Reactor at the roundhouse) and the Sentinels are `later` objects placed at half time. Killing the relay leaves the Sentinels unpowered: a second decision. |
| 5 | 3.4 "neutral, killable targets (a stand-in structure until art line A's model)" | Every `u2050.obj.*` is `unattackable` and `immortal`. Killable neutral structures exist only as town garrisons (`u2050.garrison.*`, `immuneToCapture`) and props. Kiln fire hits enemies only (`combat/kilnFire.ts`), and owner 0 is `neutral` to everyone (`core/players.ts:44`). | Blocks are owner 0 (exempt from spacing), killed by direct attack, never by fire, as the rework intends. Stand-in template chosen and proven in M3.4 (section 4, R2). Fire's job is the repair crews and the AI's army. |
| 6 | 3.5 "fire it at the grid hub" | The Fusion Silo's Deep Bore: a drawn line up to 1,200 long collapses each enemy structure within 50 of it (2,500 damage) and takes a fifth of every ground unit's health on it; recharge 5:00 (`Power_DeepBore`, `reloadMs` 300000). A pre-built silo starts its countdown when placed (`power/kernel.ts` `construct`), and a disabled or unpowered one pauses. | A placed silo charges from the first tick. Hub pieces use a template under 2,500 health (a Core is 1,700), so one bore kills what it crosses. No new "power fired" condition: the win is the hub destroyed by any means. |
| 7 | 3.3 "the Crawler is your only factory" | `base: "none"` starts the player with no builder. The Forge Crawler (The Host only) builds Rams and Breakers while it moves (`kiln.md`). | No deny list needed: with no Rigger nothing else can be built. M3.3 first confirms a lone Crawler can build with no other building standing (section 4, R3). |
| 8 | 3.1 "claim the four crusher heads" | A Levy claims a neutral `capturable` in 30 s on the Solar Tower, paused by enemy infantry (`combat/claims.ts`). A held head is retaken only by a capture: scripted teams take only move, attack-move and guard orders, so only the machine AI's Stalkers (which capture enemy buildings, `specialAbility/captureTarget.ts`) can break the hold. | The hold is A7's `owns { team: "works", count: 4, forSeconds: 120, timer }`. Watch item: if the machine AI never retakes a head, the hold cannot break once it starts (section 2, 3.1). |
| 9 | The board shows Act 3 | The board, the locks and "Act n complete" are generic. Content and host globs read `act*/` (`content.ts:11`, `missionHost.ts:35`). `after` ids must be committed missions (`tools/content/lib/missions.ts:100`). | U0 adds the `act.3` card. No screen code. Each slice ships `after` lists that name only missions already on main. |
| 10 | Generals: Standard first, the act's three, then pick | Kiln: Ironclad gives up Flint, Bison and Airstrip; The Host gives up Anvil and Pyre and starts with the Forge Crawler; Firestorm gives up Hive and Blockhouse, and its Cinder is a rank 2 card (`content/help/u2050/factions/kiln.md`). | **3.1 Standard, 3.2 Ironclad (heavy armour), 3.3 The Host (Crawler), 3.4 Firestorm (fire), 3.5 pick.** 3.4 does not depend on the Cinder: Brands and Embers lay burning ground under Firestorm from the start. |

A5 follows the act's rule: **present only when used.** A document with no `later` object compiles to the same hash, places the same objects and writes the same bytes as before.

## 2. The missions

Content briefs. The content coder places the areas and objects (the validator checks passability, bounds and spacing; a point may move up to 150), picks the templates, and tunes counts, cash and timers until the headless tests pass. Files: `content/campaign/act3/<id>.json` and `content/campaign/words/<id>.md`. Default difficulty Easy. The board: 3.1, then 3.2 to 3.4 in any order, then 3.5. Spacing: rework 1.1 (6,000 maps: S1 3,800, S2 1,800 with a base, 1,200 without; 4,800 maps: 3,200, 1,500, 1,200). Every AI's `noRushMinutes` is at least 6. Kiln is weak against the Null Directive in balance runs (33.7%), so missions tune the AI level and the guards, never a stat.

**3.1 Redcut (`redcut`), Redcut Quarry, Standard. Base and claim-and-hold. Play-test risk.**
- **Players and spacing.** Kiln at start 2 (800,4000), the south-west pit Landfall never used. The machine AI (Null Directive) at start 4 (4000,800), Kiln's own pit in 1.1, 4,525 away (S1 3,200). A machine script player ("MERIDIAN", `colorOf` 2) carries the guards and the woken pit's frames. The four crusher heads are neutral `u2050.obj.SolarTower` objects (`owner: 0`, team `works`) beside the crushers at (2170,2400), (2400,2630), (2630,2400) and (2400,2170): 2,106 to 2,431 from the start. Their guards stand at least 1,500 and twice their range away (S2).
- **First minute.** At 0:20 Lisk: "Conveyor four's still running. Nobody's on it." She names who used to be. The camera stays with the person, and the optional objective `look` opens: get any unit to the works' edge (an `areaHas` area about 1,600 out). The starting Levy crowd gets there at about 1:00 and sees the guards before committing.
- **Rule.** `hold` (primary): own all four heads at once for 2:00, a shown countdown that resets, written `owns { player: 1, team: "works", count: 4, forSeconds: 120, timer: "hold" }` (A6, A7). Ostrow names the trade in one line: one big crowd that wins every fight but runs hot, or four small ones that claim at once and break easily. The map's War Factory (2400,3340) and the shared docks are side prizes.
- **Twist.** The first claim, or 12:00 (Hard 9:00) if nothing is claimed, wakes the north-west pit (start 1, 800,800). Announced 30 s ahead with a MERIDIAN fault log, without moving the camera. Frames come out of its east gate (about 3,265 away, S2) toward the works, so the hold faces two ways. The time fallback keeps an idle Hard player's loss off the AI alone.
- **Win:** `hold`. **Loss:** slot 1 defeated.
- **Watch (why it may fall to 3):** if the machine AI never retakes a head, the hold cannot break once all four are held, and the twist is only a fight. Tune the guards so four held comes late, and log what the headless win saw (whether any head changed hands). If it never happens, bring solar.io an `orderTeam` capture order as a later engine addition. Do not add it in this act.

**3.2 Iron Tide (`iron-tide`), Ironvale Yards, Ironclad. Timed push.**
- **Players and spacing.** Kiln at start 1 (3000,800) with a base and a heavy column (Ironclad Rams and Anvils, counts by difficulty). Argent AI at start 4 (3000,5200), 4,400 (S1). Using Argent keeps Act 3 from being five machine missions, and lets Varga be heard. A machine script player holds four crossings with guard teams (units, S2): the mid pair C23 (≈1095,3000) and C56 (≈4905,3000) at 2,910, and the deep pair C34 (≈2047,4650) and C45 (≈3953,4650) at 3,966, at Argent's door. The two crossings at Kiln's yard (C12, C61) are Kiln's and do not count.
- **First minute.** The clock starts at 0:00: "Crossing window" 7:00 Easy, 6:00 Normal, 5:30 Hard. Ostrow names both mid crossings and the camera stays with the person. The column is already at the yard mouth, so it moves at once.
- **Rule.** A crossing breaks when its guard team is destroyed and a slot-1 unit stands in its area (`teamDestroyed` plus `areaHas`). Each break restarts the window and the `half` timer (`startTimer` restarts) and sends a short Kiln rail reinforcement. **Win:** `atLeast 3 of objective crossN complete` (A9). **Loss:** the window runs out (`timerDone`), or slot 1 defeated.
- **Twist.** The first time `half` runs out, the roundhouse relay comes on: `placeObjects` places a machine Reactor at the roundhouse (2,200, S2) and Sentinels at each crossing not yet broken (`not objective crossN complete`). MERIDIAN logs it, with a camera pan. The Sentinels draw from the relay: kill it (2,200 out, off the route) and they go dark, or push through them.
- **Decision.** West or east for the deep crossing, and whether to spend time on the relay.
- **Watch:** Argent's AI may fight the machine guards at its own door. Breaking still needs the player standing there, so that only helps the player. Note it in the headless log.

**3.3 The Line (`the-line`), Ashgrove Interchange, The Host. Pursuit, no base.** As rework 2.4, with these build notes:
- **Players and spacing.** `base: "none"`. Kiln at start 2 (800,4000): a Forge Crawler (team `crawler`), Rams, Levies, Breakers, $4,000. The machine line crew walks from start 4 (4000,800), 4,525 away, as four teams so a relay needs a live Assembler: `asmA` and `escortA` (north branch), `asmB` and `escortB` (south branch). All four walk together until the overpass.
- **Stations.** North War Factory (2400,1200), the overpass (2400,2400), then west: Drone Tower (930,2400) at 1,605 and motorway end (200,2400) at 1,709; or south: the south War Factory (2400,3600) at 1,649 and the south motorway end (2400,4600) at 1,709. Each relay (a Reactor and a Sentinel, `later`) passes S2 (1,200, and twice the Sentinel's 240).
- **Rule.** The crew arrives (`areaHas { team }`), stops for a shown 60 s ("Relay N up in"), and the relay is placed only if the branch still has an Assembler (`not teamDestroyed asmA`). Then it moves on (`orderTeam` with `via`). The design's separate "Line closes in" clock is dropped: the stop timers are the clock, so the screen never disagrees with the crew.
- **First minute.** 0:00 Ostrow: "They're wiring the interchange. Cut the line before it closes." The camera stays on the player's army. The crew reaches station 1 at about 1:30, so the player picks the intercept point at once.
- **Twist.** At the overpass the crew splits: `asmB` and `escortB` turn south toward the player's own suburb and the War Factory the player may have taken.
- **Win:** `teamDestroyed asmA` and `teamDestroyed asmB`. **Loss:** either branch's last relay placed (a flag the placement trigger sets), or `teamDestroyed crawler`.
- **Confirm first:** the crew's route paths cleanly over the motorway embankments and through the underpasses (ratings note). Check each leg with the map's path probe before any tuning. A leg that cannot path is a map gap (section 4, M1), not a mission workaround.

**3.4 Firebreak (`firebreak`), Brightmesa, Firestorm. Destroy targets. Play-test risk.** As rework 3, with these build notes:
- **Players and spacing.** Kiln at start 1 (3000,800) with a base. Machine AI at start 4 (3000,5200), 4,400 (S1). A machine script player for the guards and crews. Six blocks, one in each of the farm's six array clusters about 700 round the substation (3000,3000): each block is team `blockN` (`owner: 0`, stand-in template, R2) with one start object and one `later` copy at the same point. The nearest two clusters are about 1,500 and 1,650 from the start and unguarded; the other four are guarded at 2,200 or more (S2).
- **First minute.** "Farm online" starts at 0:00 (16:00 Easy, 15:00 Normal, 14:00 Hard). At 0:30 Lisk names the near block and who it powers. The camera stays with the person. The starting Brands and Embers reach it at about 1:15.
- **Win:** four blocks down at once, `atLeast 4 of teamDestroyed blockN` (A9). A rebuilt block makes its team live again, so it counts against the player. **Loss:** `timerDone online`, or slot 1 defeated.
- **Twist.** From 7:00, each block that is down sends an Assembler crew from the substation yard (2,200, S2) to its ruin. A crew that stands on the ruin for 30 s, shown as `rebuildN` (`areaHas { player, area, forSeconds: 30, timer }`), puts the block back (`placeObjects { team: "blockN" }`). Each block can be rebuilt once (the trigger fires once). Burning ground on a ruin kills a crew in it, which is the firebreak the mission is named for.
- **Watch (why it may fall to 3):** whether burning ground's edge and time left read clearly on screen (ratings note, unproven). If the player cannot see that a ruin is still burning, the rebuild feels unfair. The QA walk checks this first. A rendering fix goes to the client owner, not into this mission.

**3.5 Deep Bore (`deep-bore`), Brightmesa, pick. Protect a charge, then strike.** Designed here (the sources give only the table row).
- **Players and spacing.** Kiln at start 2 (1094.7,1900) with a base and a placed Fusion Silo (`objects`, owner 1, team `silo`), charging from the first tick. The machine AI at start 5 (4905.3,4100), 4,400 (S1). This is a different part of the map from 3.4. The **grid hub** is three machine script structures (team `hub`, a template under 2,500 health) behind the machine base on the east rim, each at least 3,800 from the start (S1). They are spread so that no 1,200 line crosses all three.
- **First minute.** At 0:20 Ostrow: "The silo needs a line to aim at." The objective `find` opens: get a unit to the hub's look area (`areaHas`). The camera stays with the person; the farm's lines run east. A Hark or the starting scouts leave at once. At 4:30 `pingStanding { team: "hub" }` marks the pieces for a player who has not found them.
- **Rule.** The first bore is ready at 5:00 (the rule's own recharge). A silo that browns out pauses, which teaches Kiln power. The first line may take two hub pieces, or one piece and part of the machine base's power.
- **Twist.** The first hub piece destroyed, or 9:00 (Hard 7:00) if the player has not fired: MERIDIAN logs the silo as the fault. Strike teams come for it on a timetable from the empty canyons at starts 3 and 6 (2,200 and 3,811, S2), each announced 30 s ahead, without moving the camera. No enemy power hack lands on the player from 4:45 to 5:45, so the first shot is not cancelled. The hub is called breached only when a core has fallen. The time fallback gives an idle Hard player a scripted loss that does not depend on the AI.
- **Decision.** Hold the silo through the second charge, or send the army to finish the hub before the next strike lands.
- **Win:** `teamDestroyed hub`, by bore or by army. **Loss:** `teamDestroyed silo` while the hub stands, or slot 1 defeated.
- **Confirm first:** a Deep Bore can be drawn under shroud onto a point the player has seen once, and a line's reach does not depend on its distance from the silo. If either fails, `find` becomes a primary objective that must complete before the bore can matter, and the words say so.
- **Length.** About 15 minutes on Easy. That answers the ratings note ("if the defence fails late, you replay a long mission").

## 3. Engine and contract (what U0 pins and E1 and E2 build)

**Document** (`gen.mission/0`; absent when unused):
- `objects[].later?: true`: not placed at the start; placed by a `placeObjects` for its team. A team may mix start and later objects (3.4's blocks).
- Action `{ type: 'placeObjects'; team: string }`.

**Sim (A5):**
- `placeMission` skips `later` objects.
- `placeObjects` issues `mission.placeObjects { team }` under the existing `missionOnly` gate (`core/world.ts:308` refuses every `mission.*` not from the director, so the gate needs no edit).
- The handler creates the team's later objects in file order with `createObjects` (exact point, complete, `buildComplete`) and appends their ids to the team's record. A team's record already exists from the start (`initialMissionState` lists every object's team).
- **No new state.** The team record is already hashed and saved, and the validator keeps each team to one `placeObjects`, so the director needs no "placed" record. A mission without `later` writes the same bytes.
- **Placement over units:** a structure placed where units stand must not trap them, as in 3.4 where the crew stands on the ruin, or 3.2 where the Sentinels go up mid-fight. E1 proves a unit inside a placed footprint can still leave. If it cannot, the handler moves the units out deterministically. E1 picks how; no random draw.

**Validator** refuses:
- `later` that is not `true`;
- a `placeObjects` whose team has no `later` object;
- a team with `later` objects that no `placeObjects` names;
- two `placeObjects` naming the same team;
- **and spaces each hostile `later` object under S2** (twice its range, at least the S2 number), never S1, whether or not the player has a base (rework 1.1: "So do structures placed mid-mission"). Owner 0 stays exempt.

**Risk.** A5 adds a director command and changes team records mid-game, so saves and replays carry it. It goes to the verifier.

## 4. Prerequisites and requests to other tracks

This track edits no AI code, no balance number in `content/packs/**` or `tools/content/**`, and no map art. Mission files set their own counts, cash, AI levels and timers. That is mission tuning, not balance.

| | What | Owner | Blocks? |
|---|---|---|---|
| **R1 AI** | The machine AI builds and defends on Redcut (3.1) and Brightmesa (3.4, 3.5) against a Kiln player, and Argent's on Ironvale (3.2). Act 2's P2b proved the machine AI on Coldwater only. | AI track | No. Each mission's scripted pressure (3.1 and 3.5's time fallbacks, 3.2 and 3.4's clocks) keeps the Hard idle loss off the AI. A stalled AI in a headless run goes to the AI track with the run's log. |
| **R2 Solar block template** | A killable, neutral, non-capturable structure that looks like an array block (`u2050.obj.SolarBlock`, art line A). Until then M3.4 uses a stand-in from the current roster. Its first test proves the stand-in can be attacked at owner 0 and `teamDestroyed` fires. | Rules and art owner | No. Swapping the template later moves only 3.4's compiled hash and probe. A new template in the rules may move the rules hash for every u2050 scenario: that is the owner's re-record, not this track's. |
| **R3 Lone Crawler** | A Forge Crawler with no other building builds Rams and Breakers. | Rules owner, only if M3.3's first check fails | No. M3.3 checks it in its first hour. If a prerequisite blocks it, that is a rules fix, not a mission patch. |
| **M1 Ashgrove paths** | The crew's motorway and underpass legs path cleanly (the overpass bridges are named `placeholder.overpass.*` in `map.json`). | Map-art track | Only if a leg fails M3.3's path check. |
| **M2 Brightmesa farm look** | A destroyed block leaves the `u2050.prop.SolarArray` props around it standing, so a burned block does not look burned. | Art | No. Cosmetic; note for the art track. |

**Maps:** all four exist (`content/maps/core/redcut`, `ironvale`, `ashgrove`, `brightmesa`) with the starts, crushers, rail lines, farm and substation the briefs use. The missions need no map-side change beyond M1 and M2. Redcut has 1.1 and 3.1; Ironvale has 2.2, 3.2 and 4.3; Brightmesa has 3.4, 3.5 and 4.4. No map carries more than three missions.

**No stat change is requested.** If tuning shows one is needed, the mission unit writes it up for the balance track and tunes around it.

## 5. Hashes and determinism

Act 2's rules, unchanged:
- **U0, E1 and E2 move no recorded hash:** every synthetic, Zero Hour and u2050 scenario, the ten Act 1 and Act 2 probes, their compiled pins, and `test-saves --check --replay`. A moved hash in an engine unit is a fault. Stop and fix it.
- **E1 adds** one synthetic scenario, `packages/sim/scenarios/synthetic/mission-place-later.json`: a later structure placed by a trigger and a save across it. It is recorded once, in E1's own commit.
- **Each mission unit** records its own `packages/sim/scenarios/u2050/mission/<id>-probe.json` (idle slot 1, past the first-minute pull; 3.2's past the half-time placement and 3.3's past relay 1, so A5 is in the frozen gate on real content) and pins its compiled hashes per difficulty in `packages/packs/tests/campaign/<id>.test.ts`.
- **When main moves under a probe** (an AI or balance merge), the unit that merges second re-records the affected probes in one hashes-only commit and states the events did not change. Changed events are not a re-record: find out why.
- **`after`, `shown` and words are never compiled.** The `after` lists of section 7 move no hash.
- **R2's template swap** re-records 3.4's pin and probe only.

## 6. Story and voice

**The act:** Kiln loses its foundry towns to the machines and decides to break the grid rather than lose it. The Fray warned everyone in Act 2 and nobody listened. Kiln now finds out first-hand.

**The voice who cares: Mara Lisk.** She chased the Fray's thieves in 2.1 and 2.2, so the player already knows her. She counts everything twice, and in Act 3 what she counts is people: the haul crews, the towns her convoys fed, who is still in Redcut. Ostrow is blunt and leads, so he stays the commander's voice. Kaiya's note (Varga is the only one who feels like a person, because she says what she sees and it costs her) is the brief for Lisk. U0 rewrites her `people.md` card. Act 2's two rules apply:
1. **Every mission gives Lisk one line about a named person or place, not the objective.**
2. **At least one of her lines answers something the player did** (a trigger on an action, not a timer).

The words unit names any new person under `2050-originality.md` §2.

| Mission | Lisk's thread | First-minute pull (by 1:00 the player is moving) | Other voices |
|---|---|---|---|
| 3.1 | Redcut is her town. The crusher crews were her drivers' families, and the machines kept the conveyors running after everyone left. Late in the mission, a line admits the Fray were right. | 0:20: "Conveyor four's still running." Pan to the works; optional `look`. The Levies reach the edge at about 1:00. | Ostrow; MERIDIAN on the wake |
| 3.2 | The coal for the foundry towns' winter sits on Ironvale's sidings behind the wired crossings. She knows the train crews by name. | 0:00: the window clock. Ostrow names both mid crossings; the camera pans; the column is already at the yard mouth. | Varga on Argent's intercepted channel, arguing the machines are the real enemy; MERIDIAN at half time |
| 3.3 | Ashgrove's suburbs were her convoys' last stop before home. The south branch heads for a street she names. | 0:00: the crew is walking; station 1 at about 1:30; both stations shown. | Ostrow; MERIDIAN at each relay |
| 3.4 | The farm powers the hospital at a town she names. Burning it is her call too, and she says what it costs. | 0:30: the near block, unguarded; Brands reach it at about 1:15. | Ostrow; MERIDIAN on the repairs |
| 3.5 | She asks Ostrow what a broken grid means for the towns they are saving, and gets no answer. The closing line is hers. | 0:20: "The silo needs a line to aim at." `find` opens; the scouts leave at once. | Ostrow; MERIDIAN logs the silo as a fault |

**Originality.** Every name is the campaign's own. No line, name, place or mission shape comes from Zero Hour or any other game. The words reviewer checks each words file against §2.

## 7. Work units

| Unit | What | Files owned (nobody else edits them) | Seat · risk | Done when | Depends on |
|---|---|---|---|---|---|
| **U0 Contract and scaffold** | Section 3 types; format doc; `acts.md` gets `act.3` (kicker Kiln, title Heat); Lisk's `people.md` card; five empty Act 3 entries seeded in `compassWords.test.ts`, each on its own line with a comment line between, so mission units edit only their own line | `packages/packs/src/mission.ts`, `packages/packs/src/index.ts` and `sim.ts` exports, the `mission.placeObjects` command in `packages/sim/src/contracts.ts`, `docs/formats/mission.md`, `content/campaign/words/acts.md`, `people.md`, `apps/game/tests/campaign/compassWords.test.ts` (seeding only) | coder · ordinary | Typecheck green. Every committed mission compiles to its pinned hash. Frozen gate green with no hash moved. | none; **lands first** |
| **E1 A5 sim** | `placeMission` skips `later`; `placeObjects` action, command and handler; placement over units; tests | `packages/sim/src/mission/**`, `packages/sim/tests/mission/**`, `packages/sim/tests/persist/conformance.test.ts`, `packages/sim/scenarios/synthetic/mission-place-later.json` | coder · **risky**: verifier | Later objects absent at the start and present, complete and recorded on the trigger's tick. A unit in the footprint leaves. Save before and after placement: checkpoint and replay loads equal the live `hash`, `controllersHash` and `UiState.mission`, and stay equal 300 ticks on. **Break the protection:** a player-sourced `mission.placeObjects` is refused `missionOnly`; with the gate removed the test goes red. **Mutation:** stop appending placed ids to the team and the `teamDestroyed` test fails. Hash-neutral (section 5). | U0 |
| **E2 A5 validator** | Section 3 refusals and later-object spacing | `packages/packs/src/missionValidate.ts`, `packages/packs/tests/missionValidate.act3.test.ts` (new), `tools/content/lib/missions.ts` if needed | coder · ordinary | Each broken variant refused, naming its path; a hostile later Sentinel 1,000 from a base start refused under S2; all ten committed missions still clean | U0 |
| **M3.1 Redcut** | Mission file, words, driver, headless, probe, pin | `content/campaign/act3/redcut.json`, `words/redcut.md`, `apps/game/tests/campaign/redcut.headless.test.ts`, `redcutDriver.ts`, `packages/packs/tests/campaign/redcut.test.ts`, `packages/sim/scenarios/u2050/mission/redcut-probe.json`, `tools/mission/act3/redcut-probe.ts`, its own `compassWords` line | coder · ordinary | Acceptance, plus save and load mid-hold. `after: ["contagion"]`. | U0 only (no A5) |
| **M3.2 Iron Tide** | as M3.1 | the same pattern for `iron-tide` | coder · ordinary | Acceptance, plus save and load after the Sentinels are placed. `after: ["redcut"]` | E1, E2, M3.1 on main |
| **M3.3 The Line** | as M3.1; route legs may be generated by a committed script | the same pattern for `the-line`, plus `tools/mission/act3/theLine.ts` | coder · ordinary | Acceptance, plus save and load after relay 1. `after: ["redcut"]` | E1, E2, M3.1 on main |
| **M3.4 Firebreak** | as M3.1 | the same pattern for `firebreak` | coder · ordinary | Acceptance, plus save and load mid-rebuild hold and after a rebuild; the stand-in proven attackable. `after: ["redcut"]` | E1, E2, M3.1 on main |
| **M3.5 Deep Bore** | as M3.1; the driver fires the bore (`specialPower` with a line) | the same pattern for `deep-bore` | coder · ordinary | Acceptance with a bore-driven win. `after: ["iron-tide","the-line","firebreak"]` | U0 to build; **lands after** M3.2 to M3.4 |

**Acceptance for every mission unit:**
- `npm run mission -- validate` and `npm run content -- check` pass, spacing (S1, S2) included.
- **Win:** a headless scripted player on Easy reaches `gameOver` with cause `mission`, winner 1 and every primary objective complete, inside a stated limit. That is the autopilot plus a driver for base missions, and a driver alone for 3.3.
- **Loss:** on Hard with slot 1 idle, the mission ends lost by its intended path: 3.1 the base, after the pit's fallback wake; 3.2 the window; 3.3 the last relay; 3.4 farm online; 3.5 the silo, to the timed strikes.
- **S3:** idle, slot 1 takes no damage before 6:00 on Easy (2:00 for 3.3).
- **Save and load** where stated in the table above.
- The probe is recorded and the compiled hashes pinned in the unit's own test.
- Each run is logged to `logs/verification.log`. That file is append-only and shared: the merge owner keeps both sides.

**Slices (up to three coders at once; each slice lands on its own):**
1. **U0** alone.
2. **E1, E2 and M3.1** in parallel. Their files are disjoint, and Redcut needs no A5. **Slice A = M3.1**, which lands when ready: Act 3 opens after Contagion with one mission. The verifier audits E1.
3. **Slice B = M3.2, M3.3 and M3.4** in parallel, once E1, E2 and M3.1 are on main. Each owns only its own files and lands alone with `after: ["redcut"]`. The coder freed first (E2's, usually) builds **M3.5** alongside.
4. **Slice C = M3.5**, landing once M3.2 to M3.4 are on main (its `after` names them, and content check refuses an `after` id that is not committed).
5. A tester walks Act 3 in the browser on main (QA server, ports 7120 to 7139, Agent Brave, real clicks). **The play-test risks go first:**
   - 3.4: can you see where a ruin is burning and for how long? Then a crew rebuilding a block.
   - 3.1: does any head change hands during the hold? Then the pit waking.

   Then:
   - 3.2: the window resetting, the Sentinels and relay at half time;
   - 3.3: the split at the overpass, and a relay appearing;
   - 3.5: a bore fired at the hub, then the strikes on the silo.

   Then "Act 3 complete", and `window.__tips.missing()` empty.
6. `scripts/deploy-dev.sh`, so solar.io can play.

**Shared files.** U0 makes every edit to a file the missions share. A mission unit that needs a shared helper puts it in its own driver or imports Act 1 and Act 2 helpers (`missionDriver.ts`, `missionDebug.ts`) without editing them. A contract change goes back through U0's files, and E1's owner makes it.

**Landing gate, every unit:**
1. Commit.
2. `scripts/gate-remote.sh HEAD frozen` green on kamino, and `npm test` green on hoth (`scripts/gate-remote.sh HEAD fast` when hoth is loaded).
3. Merge to main.

The headless files are on the slow list (the `apps/game/tests/campaign/*.headless.test.ts` glob, already there), outside frozen and fast. Each mission unit runs its own file alone and logs the result. The nightly full run covers the rest. No per-unit full run. E1 also needs the verifier and its red-then-green proofs before it lands.

## 8. Estimate (agent hours)

| Unit | Hours |
|---|---|
| U0 | 0.75 |
| E1 (with the verifier) | 2.5 |
| E2 | 1 |
| M3.1 (hold tuning against the machine AI) | 3 |
| M3.2 (four crossings, the clock, half-time placement) | 3 |
| M3.3 (route legs, the split, Crawler production) | 3.5 |
| M3.4 (six blocks, crews, rebuild holds) | 3.5 |
| M3.5 (bore driver, two charges) | 2.5 |
| QA walkthrough | 1.5 |
| Merges and dev deploy | 1 |
| **Total** | **about 22** |

Critical path: U0, E1, the slowest of slice B, M3.5's landing, then QA. That is **about 10 hours of wall time**, plus kamino queue waits. M3.1 runs beside E1 and is off the critical path.

**Assumptions the build must confirm, not trust:**
- An owner-0 stand-in block can be attacked and destroyed (3.4).
- A lone Crawler can build (3.3).
- The crew's route paths (3.3).
- A Deep Bore can be drawn onto a point seen once, at any distance from the silo (3.5).
- A script player's Sentinels go dark when its only Reactor dies (3.2).
- The machine AI retakes heads at all (3.1).

## 9. Decisions to log in `docs/decisions.md` at merge

- A5: `objects[].later` and `placeObjects`; no new director state; one `placeObjects` per team; later hostile objects spaced under S2.
- The Act 3 general order: Standard, Ironclad, The Host, Firestorm, pick.
- 3.2: three of the four machine-held crossings (forced by S2 on Ironvale); Argent as its AI; the relay and Sentinels are later objects.
- 3.3: the stop timers replace the separate "Line closes in" clock.
- 3.4: owner-0 blocks killed by direct attack only; stand-in until R2.
- 3.5: designed here (two charges, a three-piece hub, strikes after the first bore); win by any means, no "power fired" condition.
- 3.1 and 3.5: a timed fallback for the twist, so the Hard idle loss never depends on the AI alone.
- Lisk as Act 3's voice.
