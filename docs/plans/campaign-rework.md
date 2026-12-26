# Campaign rework: spacing standard, four redesigns, ratings to 20 of 21

Dec 20, 2026 · plan for reworking Act 1 after solar.io's Landfall play (everything sat far too close together) and his rating ask (fix or replace any mission rated under 3, and get at least half to a 4 or 5). Design: `docs/plans/campaign-2050.md` (4.1 table updated with this plan). Act 1 build: `docs/plans/campaign-act1.md`. Format: `docs/formats/mission.md`. Originality: `docs/plans/2050-originality.md` §2 (every design below is our own; none names or recreates another game's mission). Ratings: `docs/plans/campaign-ratings.json`.

**Recommendation: ready to implement.** One spacing standard for every mission, enforced by the validator so it cannot drift back. Landfall moves to Redcut Quarry and keeps its tutorial role. Pine Recon and Lift are redesigned on their own maps. The Line (3.3) is replaced by a pursuit mission. Rail Ghosts (2.2) and Iron Tide (3.2) each get one specific change. The result is **15 of 21 missions at 4** (71%), up from 9, and none below 3. Six of the 15 are paper ratings for designs nobody has played, so the plan leaves margin: if two of them come back at 3 after solar.io plays them, it is still 13. A later pass (section 3, Dec 20) lifts the five unbuilt missions still at 3, which makes **20 of 21** on paper; only 1.2 stays at 3.

The engine needs two small things for Act 1: a `not` condition and a timed hold on `areaHas` (`forSeconds`), plus the spacing check in the validator. Act 3's redesign needs a third thing, objects placed mid-mission, which is built with Act 3 and not here. The later lifts add two small ones, neutral mission objects with `owns { team }` and a timed hold on `owns` (A6, A7), built with the first mission that uses them. The build is about 14 agent hours on three tracks, roughly 8 hours of wall time.

**solar.io decides** (each has a default, and the plan proceeds on the default):
1. Landfall's map: **Redcut Quarry (Rec)** or Saltreach. See 1.4.
2. 3.3 The Line changes type, from survival waves to a pursuit: **replace (Rec)** or keep survival with fixes (it stays a 2 or 3).
3. Landfall's 30-second power surge in a first mission: **keep (Rec)** or drop it. Without the surge Landfall still meets three of the four tests, but it becomes the 4 most likely to fall to 3 once played.

## 0. How the ratings are given

Each mission is scored against four tests:

- **(a) Decision:** the player makes a choice that changes how the mission plays.
- **(b) Hook or twist:** a rule or an event that makes this mission play unlike the others, such as 1.5's four-minute power cut, or a turn mid-mission that the briefing does not give away.
- **(c) Fair:** no failure the player could not see coming, and none that cannot be recovered from.
- **(d) Replay:** a second play goes differently, because of the AI, the player's choice or chance.

| Rating | Means |
|---|---|
| 5 | All four tests, **and** a human play that confirms it. No mission gets a 5 on paper. |
| 4 | Three or four of the tests. |
| 3 | Two of the tests. A sound mission of a familiar type. |
| 2 | One test, or a known unfair failure. |
| 1 | Broken or trivial. |

The basis is named for every mission in `campaign-ratings.json`: built and tested (test runs), built and played by solar.io, or a design estimate. The ratings this plan does not touch were left as they were, except for notes the spacing standard adds. Applying the tests to them gives the same numbers. For example, 1.5 passes (a), (b) and (c) but fails (d), which makes it a 4. 1.2 passes only (c) and (d), which makes it a 3.

## 1. Spacing standard

### 1.1 The rules

"Start" means slot 1's start position. A mission with no base (`base: "none"`) uses the centre of the area where its first placed group stands (the drop, the quay). "Hostile" means owned by any player not on slot 1's team, whether an AI or a script player. Distances are straight lines in world units. A straight line is the shortest any route can be, so a route is never shorter than the number the check uses.

| Map width | S1: enemy base, at least | S2: first hostile, at least (base and defend missions) | S2: first hostile, at least (missions with no base) |
|---|---|---|---|
| below 3,200 (First Light, 2,000) | **not allowed for a campaign mission** | | |
| 3,200 (Calder Ford, Hollow Pines) | 2,400 | 1,200 | 1,200 |
| 4,800 (Saltreach, Marrowdyke, Redcut, Ashgrove) | 3,200 | 1,500 | 1,200 |
| 6,000 (Coldwater, Brightmesa, Ironvale, Hollowmere) | 3,800 | 1,800 | 1,200 |

- **S1, enemy base.** Applies to every hostile AI slot's start and, in a mission where the player has a base, every hostile structure placed at the start (`objects` whose template is a structure). In a mission with no base, hostile structures are objectives, not a base (Lift's machine relay), so they fall under S2. So do structures placed mid-mission (A5, 3.3's relays). On 3,200 maps this allows the far start (2,489). On 4,800 maps it allows an adjacent corner (3,200) or the diagonal (4,525). On 6,000 maps it rules out a neighbouring start (2,200) and allows only the non-adjacent starts (3,811 and 4,400), so 4.3 and the finale must put enemies there.
- **S2, first hostile.** Applies to every hostile unit placed at the start, every area where a hostile team is spawned, and the hostile structures that S1 leaves out. Whichever is larger counts: the number in the table, or twice the longest weapon range in that group. With twice the range, nothing hostile can shoot the start from where it stands, and nothing can walk into range of it in a few seconds. For example, the Pyre's range is 380 (`Weapon_HeavyArtillery`, `content/packs/u2050-rules/rules/weapons.json`), which gives 760, and the Writ's is 460, which gives 920.
- **S3, time to first contact.** This is the first tick any slot-1 object takes damage while slot 1 sits idle.

  | Mission kind | Easy | Normal | Hard |
  |---|---|---|---|
  | Base missions | 6:00 | 5:00 | 4:00 |
  | Missions that start with a base already built (defend: 1.2, 1.5) | 3:00 | 3:00 | 3:00 |
  | Missions with no base | 2:00 | 2:00 | 2:00 |

  An AI slot's `noRushMinutes` must be at least the Easy number for a base mission.
- **No exemptions in the file.** A design that needs to break a rule comes to solar.io.

**Where each rule is checked.** S1 and S2 are static, so the validator checks them: `npm run mission -- validate` and `npm run content -- check` (section 4, A3). S3 depends on play, so each mission's headless test checks it (section 5).

### 1.2 Act 1 against the standard

| Mission | Map (width) | S1 enemy base | S2 nearest hostile | S3 first contact | Verdict |
|---|---|---|---|---|---|
| 1.1 Landfall | First Light (2,000) | Kiln start **1,309** | probe spawned at `eastRidge`, **962** | the probe comes as soon as the base is up, about 3 to 4 minutes | **Breaks all three.** Moves to Redcut Quarry (2.1) |
| 1.2 The Ford | Calder Ford (3,200) | Kiln start 2,489, passes | `kilnBank` spawn 1,739, passes | first wave at **2:30** (`time atLeast 150`) | **Breaks S3.** First wave on a hidden timer at 3:30, 3:15 and 3:00 by difficulty. Retune Easy at the same time: the test player wins only at 23.9 of 25 minutes |
| 1.3 Pine Recon | Hollow Pines (3,200) | no enemy base | `guardA` and battery A **1,001** from the drop (the 2× range test passes at 760) | n/a | **Breaks S2.** New positions in 2.2 |
| 1.4 Lift | Saltreach (4,800) | no enemy base | raiders spawn at `hideA`, **1,031**; `ambush1` 1,005 | ambushes are spawned when the convoy arrives | **Breaks S2.** Redesigned in 2.3 |
| 1.5 Dark Harbour | Marrowdyke (4,800) | relay site 4,525, passes | `machineYard` 3,667; relay guard 4,525, passes | first wave when the power cut starts, 5:00 Easy and 4:00 Hard, passes | **Passes.** No change |

### 1.3 The unbuilt missions

The 4.1 table in the design now names which starts the six-start maps must use. The validator applies the standard to Acts 2 to 4 as they are built, so nothing else needs to happen now.

### 1.4 Landfall's map: Redcut Quarry

**Recommended: Redcut Quarry** (4,800 wide, four corners). The player takes the north-west pit (start 1, 800,800) and Kiln takes the north-east pit (start 4, 4000,800), 3,200 apart. The ground route between them is the same length.

Why Redcut is the right tutorial map:
- **Easy to read.** Each base is the floor of a pit with three haul ramps, so a new player sees at once where an attack can come from.
- **An economy lesson built into the map.** The pit has two supply docks of its own for the first Depot. A third dock sits on the haul road between the two pits, at 2400,1060.
- **A decision built into the map.** Between the pits stand an old quarry cannon (2375,580) and a War Factory (2400,1460). The cannon shells everyone within 480 until someone takes it, and the shared dock is 481 from it. Section 2.1 builds the mission's decision around these.
- **The story fits.** Redcut is foundry country. A Kiln foundry crew seizing a quarry in the Marches is what Landfall's brief already describes. Act 3's 3.1 comes back to Redcut as Kiln, for the central works, a part of the map Landfall never uses.
- **Act 1 gets five different maps:** Redcut, Calder Ford, Hollow Pines, Saltreach and Marrowdyke.

Rejected:
- **Saltreach.** The name fits a landing from the sea, but Lift is already there. Its water-split quays also make the first attack route long and full of turns for a first mission.
- **Calder Ford and Hollow Pines.** These are 1.2's and 1.3's maps, which the player meets next.
- **Marrowdyke.** This is 1.5's map.
- **Ashgrove.** Its underpasses are hard to read in a first game.
- **The 6,000 maps.** Too big for a first mission.

First Light stays the map of the first-game skirmish (`apps/game/src/ui/theme2050/firstGame/setup.ts`) and leaves the campaign.

## 2. Redesigns of the missions below 3

### 2.1 Landfall (1.1): fix, keep the tutorial role. Rating 2 → **4** (low confidence)

**Setup.** Redcut Quarry. The player is Argent with the Standard general, in the north-west pit, with $10,000, a builder and a landing party of two Wardens and a Lancer. Kiln is a skirmish AI in the north-east pit, with `noRushMinutes: 8` and a level that follows the difficulty. A Kiln script player (`colorOf` 2) carries the scripted probe. No superweapons.

**Minute by minute (Easy):**

| When | What happens |
|---|---|
| 0:00 to 4:00 | The coach's build order: Fusion Plant, Depot at the pit's own dock, Muster Point (objective `establish`). The words come from the first-game coach where they fit. Halloran adds one line: "The haul road east of the pit is the only way Kiln can reach us." |
| from 0:30 | **The decision opens.** Varga marks the haul yard between the pits: the old quarry cannon, the shared dock and the War Factory. Two optional objectives go up: "Take the quarry cannon" (`owns` the cannon) and "Take the War Factory" (`owns` it). The landing party can reach either in about 50 seconds, but not both before Kiln comes. The cannon shells anyone within 480 until a soldier stands right beside it, and the hint says so. Taking the cannon makes the shared dock safe for a second Depot. Taking the War Factory sends two Wardens and a Dart every 60 seconds. The Kiln AI may claim one itself. |
| 4:00 | `establish` completes. The Mesh objective opens (an optional Relay Pylon), as today. |
| 7:00 (Normal 6:00, Hard 5:00) | The Kiln probe (Levies, plus Rams on Normal and Hard) is spawned at the north-east pit's west gate (3350,800), 2,550 from the start. It attack-moves down the haul road through the yard to the pit. If the player holds the cannon, the probe walks under its fire. |
| 8:00 | The Kiln AI's no-rush ends, and it plays as a skirmish AI from here on. |
| probe destroyed | `hold` completes and `break` opens: "Destroy the Kiln yard in the north-east pit." |
| `break` + 90 s | **Twist.** Varga: "That relay in the works yard is pulling power from everything. We lose ours in 30 seconds, and so do they." A shown timer counts 30 seconds, then `powerCut` hits slot 1 and slot 2 for 30, 25 or 20 seconds by difficulty. Kiln's powered defences go dark too. An army already at Kiln's ramp gets a free window, and a base the player has not defended is exposed for the same window. |
| win | Slot 2 is defeated. Varga's last line plants the story thread: the relay switched itself on. |

**Why it is fun.** The player has to decide early, while still learning to build, whether to spend the landing party on the cannon, the factory or neither. The map shows what each choice is worth. The surge turns power, the act's theme, into an opening for an attack instead of a punishment, and it previews 1.5 without spending 1.5's hook (a four-minute cut with waves). Tests: (a) yes, (b) yes, (c) yes, (d) yes, because the Kiln AI is a real AI. That is all four, held to 4 until played. This is the lowest-confidence 4 in the plan, because a tutorial's first four minutes are instructions. Without the surge (question 3) it fails (b). It would still meet three tests, but it would be the 4 most likely to fall to 3 once played.

| Issue (`ratings.json` 1.1) | How the design removes it |
|---|---|
| Small map; the Kiln yard is 1,309 away; the fight starts before the base is up | Kiln is 3,200 away on a full-size map. The probe is spawned 2,550 away. The AI's no-rush runs to 8:00. |
| The probe comes in about 5 minutes, leaving little room to learn the build | The probe runs on a timer: 7:00 on Easy, whatever the player builds. It meets the player at the haul yard, 1,600 from the Hub, not at the base. |
| A straight build-then-attack with no twist | The haul-yard choice, and the surge window. |

**Engine:** nothing new (`owns`, timers and `powerCut` exist).

### 2.2 Pine Recon (1.3): fix. Rating 1 → **4**

**Two findings first.**
1. **The ground team never had a Mesh.** In today's mission no ground unit can fight with the Mesh. A Kite joins the Mesh only through a Command Hub, a Relay Drop or a Relay Pylon (the Kite's `aura` config, `objects.json`; `joined` at `packages/sim/src/combat/aura.ts:103`). A Conductor's drones attack only inside a joined node (`aura.ts:202`). A mission with no base has none of these, so the drones never attack, and Varga's line "The Mesh still reaches you out there" is false.
2. **The answer is already in the roster.** Netrunner's Forward Relay is a Mesh anchor of its own: Mesh radius 250, a stealth detector at 400, repair within 120, and a point-defence laser. The laser targets `artilleryShell` within 260, with a 160-range beam, 100 damage and a 400 ms reload (`Weapon_ForwardRelayBeam`). A Pyre shell (`Shot_ArtilleryShell`) has 40 health.

**Setup.** Hollow Pines. The player is Argent with the Netrunner general and no base. The drop is the north-west clearing (720,720). The strike group:
- the **Lantern**, a Forward Relay in its own team, `lantern`;
- Conductors ×2 and Wardens ×6;
- Kites ×2 and one Shade (one strike, since it has no Flight Deck).

A Kiln script player holds three batteries. Each is two Pyres on Easy and three on Hard, guarded by Levies and Breakers, with a Thresher (flak) at every battery on Hard and at battery A only on Normal (2026-12-21, `campaign-act1.md` section 10). The positions avoid the neutral cannons and the drone towers:

| Battery | Area centre | From the drop |
|---|---|---|
| A, west junction | (800,2200) | 1,482 |
| C, south road | (1700,2500) | 2,032 |
| B, east junction | (2600,1500) | 2,035 |
| fall-back site, Kiln's empty clearing | (2500,2400) | 2,448 |

All pass S2: at least 1,200, and above 760 (twice the Pyre's range). The content coder may move each point up to 150 to satisfy passability and neutral ranges.

**The rule that changes the mission.** A battery is **marked** in one of two ways:
- the Lantern stands inside its area for **20 seconds without a break** (`areaHas { team: "lantern", count: 1, forSeconds: 20 }`), shown as a countdown in the panel; or
- every Pyre of that battery is destroyed (`teamDestroyed`).

Aircraft never mark. The win is all three marked before dawn. The loss is dawn, or the Lantern destroyed. The Lantern is one unit the player controls, it is in the briefing, and its health shows.

**Minute by minute (Easy):**

| When | What happens |
|---|---|
| 0:00 | Dawn in 14:00 (13:00 Normal, 12:00 Hard). Halloran: "The Lantern is your uplink and your umbrella. Shells die in its light. Keep the squad inside it." The north road east of the drop runs under a neutral drone tower and two quarry cannons. The briefing says so, which steers a careful player to the west road. |
| 0:30 to 2:00 | The Kites scout ahead. They are stealthed only while still, and a Thresher's flak can see one that moves. Parking them over a battery shows its guard. |
| about 2:00 | Battery A. The Pyres open up at 380 and their shells die over the Lantern. Wardens and Conductor drones fight the guard inside the Lantern's 250 Mesh ring. Up close, under the Pyre's 120 minimum range, the guns cannot touch the squad. Then 20 seconds of uplink. |
| first mark | **Twist.** Kiln realises what is happening. The farthest unmarked battery packs up and drives to the fall-back site along the south road. A Pyre must stow before it moves and deploy before it fires, so the column is helpless for about a minute. Varga calls it out and the camera pans to it. The Shade's loitering munitions dive on whatever moves under them, and a moving column is the best target in the mission. If every Pyre of a battery dies, the battery counts as marked. |
| 6:00 to 12:00 | The other two batteries, in the order the player picks. |
| win | Halloran: "Three positions, three uplinks. The artillery takes it from here." |

**Why it is fun.**
- **Decisions:** the order of the batteries; where to park the Kites; when to spend the one Shade strike (on a dug-in battery, where it is weak, or on the column, where it is strong if you catch it); and whether to take the neutral War Factory at (760,1710), right on the way to battery A.
- **Twist:** the battery that moves.
- **Fair:** the only sudden loss is the Lantern, which is visible and controlled.
- **Replay:** a fixed script, so a second play differs only by the order the player picks.

That is (a), (b) and (c): **4**.

| Issue (`ratings.json` 1.3) | How the design removes it |
|---|---|
| Too easy: fly the three aircraft to each position and win in under a minute | Aircraft cannot mark. Only the Lantern can, and it needs a 20-second unbroken hold beside the guns. |
| The ground team is useless: the artillery kills it about 450 out | The Lantern's laser shoots the shells down. The Conductors' drones now have a Mesh. The squad is the only way to mark, or to finish a battery. |
| Needs a redesign before it is fun | This section. The headless test makes the air-only run a loss (section 5). |

**Engine:** `areaHas.forSeconds`, with its shown countdown (section 4, A2).

### 2.3 Lift (1.4): fix. Rating 2 → **4**

**Setup.** Saltreach. The player is Argent with the Skyward general and no base, at the south-west quay (800,4000). The escort:
- Menders ×2, Wardens ×6, Lancers ×3, Sabres ×2 and Talons ×2;
- two Comets that arrive at 4:00, as today.

The evacuees are a script player (`colorOf` 1) with **15 trucks** (Darts) parked at the quay at the start, as three convoys of five: `convoyA`, `convoyB` and `convoyC`. The destination is the north quay harbour (1800,650).

**Two roads**, both checked against the map's own path probe:

| Road | Route | Who holds it |
|---|---|---|
| **Bridge road** (shorter) | quay → causeway (790,3300) → south yard (950,2800) → sheds (1250,2100) → swing bridge (1655,1585) → north quay (1750,1300) → harbour | Kiln raiders at the sheds camp (1300,2300), 1,772 from the quay, guarding |
| **Headland road** (longer) | south yard → west quay north (700,2000) → causeway (650,1425) → headland (1000,900) → east causeway (1400,700) → harbour | Clear at the start. A machine relay with dormant frames stands in the headland's west corner (500,1100), 2,915 from the quay, off the road |

Every point avoids the two harbour cannons, which have a 480 range. The harbour is 618 from the nearer one.

**The rule that removes the unseen ambush.** A convoy moves **one waypoint at a time**. It moves to the next waypoint only when that waypoint is **secured**: a slot-1 unit is inside it, and no hostile unit is.

`areaHas(player 1) ∧ not(any(areaHas(player 3), areaHas(player 4)))`

A convoy waiting at the quay takes whichever road's first waypoint is secured first. If both are, it takes the bridge road. Nothing is ever spawned on a convoy's leg. The Kiln landing parties at 6:00 and 10:00 are announced 30 seconds ahead (a say line and a camera pan). They come ashore at the west quay's shore and attack-move to the sheds. An idle player's trucks never leave the quay.

**Win and loss.**
- **Win:** the quota of trucks stands in the harbour: 9 on Easy, 11 on Normal, 12 on Hard. Lost trucks cost quota, not the mission.
- **Loss:**
  - fewer live trucks than the quota (`not(owns(player 2, u2050.Dart, quota))`);
  - or the escort is gone;
  - or the "Last ship" timer runs out: 18:00 Easy, 16:00 Normal, 15:00 Hard.

**Minute by minute (Easy):**

| When | What happens |
|---|---|
| 0:00 | Quill shows both roads and the sheds camp, with a camera pan. The Talons are fast enough to scout either road in 30 seconds. |
| 1:00 to 4:00 | The escort secures the bridge road leg by leg and fights the sheds camp. `convoyA` follows behind. The Menders keep the Wardens up. |
| 4:00 | The Comets arrive (the lesson): a bombing run cannot be touched until the bomb drops. Use them on the sheds camp, or keep them. |
| first convoy in, or 8:00, whichever is first | **Twist.** The machines wake. Their frames walk onto the headland road and guard the causeway (650,1425). They do not chase anyone. Varga: "They are not shooting at us. They are building." This is the act's first sight of the machines at work. The road a careful player was saving for convoys B and C is now held by something new. Clear it, or run the remaining convoys over the bridge, past whatever is left of Kiln. |
| 6:00 and 10:00 | Kiln landing parties, announced, aimed at the sheds. |
| 12:00 to 16:00 | Convoys B and C. The player decides whether to split the escort to hold both roads or to run one big column. |

**Why it is fun.** The player sets the pace. The road choice is real, and the twist takes away the safe road halfway through. The quota means one bad leg costs trucks, not the mission. Tests: (a) yes, (b) yes, (c) yes. (d) is partial: the landings are fixed. That makes it **4**.

| Issue (`ratings.json` 1.4) | How the design removes it |
|---|---|
| A convoy dying to an ambush the player could not see ends the mission | No ambush is spawned on a leg. A convoy enters only waypoints the player holds and no hostile holds. A lost truck costs quota, not the mission. |
| No base, only the given units | Kept on purpose: the lesson is the escort, Mender and Comet. The decisions come from roads, pace and the Comets, not from a base. |
| Short (about 5 minutes), and on Hard the first convoy slips past its ambush | The player sets the pace, so it runs 12 to 16 minutes. Difficulty scales by the camp's size, the landings and the quota, never by a trigger's timing. Every difficulty has 15 trucks (today Hard has fewer, which made Hard easier). |

**Engine:** `not` (section 4, A1). The leg moves are ordinary triggers, about 11 per convoy. The content coder may generate them with a small script, and the committed JSON is its output.

### 2.4 The Line (3.3): replace. Rating 2 → **4**

A fix cannot reach 4. Survival waves would still be the third defend-style mission, and holding still for 15 minutes fails tests (a) and (b). **The replacement keeps the mission's number, name, map, side and lessons (Forge Crawler, front-line production) and changes the type to a pursuit**, which no other mission in the campaign is.

**Setup.** Ashgrove Interchange. Kiln with The Host general and no base, in the south-west suburb (start 2, 800,4000):
- a Forge Crawler, Rams ×6, Levies ×10 and Breakers ×4;
- $4,000.

The Crawler is the only factory. It builds Rams and Breakers while it moves, and it repairs vehicles near it.

The machines' **line crew** starts in the north-east suburb (start 4, 4000,800), 4,525 away: three Assemblers, plus Phalanx and Rippers as escort, scaled by difficulty. It walks a visible route along the motorway. It stops 60 seconds at each of four stations, and at each stop a relay (a Reactor and a Sentinel) appears:

| Station | Where | From the player's start |
|---|---|---|
| 1 | north War Factory (2400,1200) | |
| 2 | the overpass (2400,2400) | |
| 3 | west Drone Tower (930,2400) | 1,605 |
| 4 | west motorway end (200,2400) | 1,709 |

Every station passes S2 (1,500). Each standing relay powers Sentinels that guard the line behind the crew.

**Minute by minute (Easy):**

| When | What happens |
|---|---|
| 0:00 | Ostrow: "They are wiring the interchange to the grid. Cut the line before it closes." A shown timer reads "Line closes in" 14:00, scaled. The camera shows the crew and its four stations. |
| 0:00 to 3:00 | **Decision.** Intercept early at station 2, under the guns of relay 1, or late at station 3, closer to home but with two relays behind the crew. The Crawler builds on the move. Taking the south War Factory (2400,3600) sends three Levies every 60 seconds, and taking the Solar Tower (540,2400) pays: front-line production fed by ground the player takes. |
| crew reaches the overpass | **Twist.** The crew splits. One Assembler and half the escort turn south toward the south War Factory, a two-station branch aimed at the player's own suburb. The player cannot catch both halves with one army, which is what the Crawler's field production is for. |
| win | Every Assembler is destroyed. |
| loss | Either branch's last relay stands, or the Forge Crawler is destroyed. |

**Why it is fun.** The intercept point, the split and the build-on-the-move economy give (a), (b) and (c). (d) is partial. That makes it **4**.

| Issue (`ratings.json` 3.3) | How the design removes it |
|---|---|
| Fifteen minutes of survival waves, the most repeated mission type | A pursuit across the interchange, and the player chooses where to fight. |
| Third defend-style mission in the campaign | Not a defend. The player has no base to hold. |

**Engine (Act 3, not this landing):** `objects` placed later, with a `placeObjects { team }` action (section 4, A5). The crew's stops are timers plus routes, which exist today.

## 3. Lifting the unbuilt 3s to 4

Even if all four redesigns land at 4, that makes 13 of 21, already past the 11 solar.io asked for. The lifts below give margin, because many of the fours are paper ratings. 2.2 and 3.2 came with this plan. The other five are a later pass (Dec 20) over every unbuilt mission still at 3, held to the same rules: a decision the player owns, a turn or a rule the briefing does not give away, no stall and no dead end, and the spacing standard (1.1) checked on the coordinates given. All seven are unbuilt (Acts 2 to 4), so each change costs design text now and nothing in the Act 1 build. Their engine needs are A5 to A7 (section 4). Each is a design estimate; none is a 5 on paper.

| Mission | The change | Tests met | New rating |
|---|---|---|---|
| **2.2 Rail Ghosts** (Fray, Ironvale) | **A timetable raid.** Supply trains are script teams running fixed rail routes (`via`), and each departure shows as a timer. The player picks which trains to hit and where along the line. Stealth becomes readable: the only detectors are signal towers placed at the crossings and named in the briefing, with their ranges shown on screen. Nothing roaming detects before 10:00. **Twist:** at 10:00 an armoured train with a detector runs the line, and the Caravan must pack up and hide or lose its cover. | (a) which trains and where; (b) the armoured train; (c) detection the player can see | **4** (was 3) |
| **3.2 Iron Tide** (Kiln, Ironvale) | **Any three of the six rail crossings**, in the order the player picks. Breaking a crossing **resets the clock** to 6:00 (`startTimer` already restarts a running timer), so a stalled first crossing costs time but cannot end the run by itself. The mission gives fewer, heavier units, so fewer jam in a crossing. **Twist:** at half time the roundhouse relay switches on Sentinels at every crossing not yet broken, so the order matters. | (a) which crossings; (b) the relay switching on; (c) no stall death spiral; (d) partly | **4** (was 3) |

| **2.4 Turbine Hall** (Fray, Coldwater) | **Any three of six dam halls, held at once for 3:00.** Each dam hall's grid node is a neutral capturable placed beside it (`u2050.obj.SolarTower`: it cannot be destroyed, and it pays its holder 40 every 10 s), so a fourth hall is income and insurance. The hold is one shown countdown that resets when the count drops below three, so a lost hall costs time, not the mission. The Fray hold start 1; Argent and Kiln are AIs at starts 3 and 5 (3,811, S1). The two halls by the player's valley (about 1,130 and 1,280 from the start) are free. The other four sit beside Argent's or Kiln's valley, two on the near side (about 3,200 and 3,310) and two beyond (about 4,420 and 4,470), all guarded by placed units (S2). The third hall is the decision: whose, and whether to pack the Hideout and move closer (2.3's lesson). **Twist:** the first time the hold starts, MERIDIAN logs the halls as faults, and repair crews walk out of the two empty valleys (starts 2 and 6, 2,200 away) at the two "safe" halls, announced 30 s ahead with a camera pan. A Jack can turn a frame for a while (`override`, machines only), so the crews are also a prize. | (a) which third hall and whose, and whether to move the base; (b) the crews behind you; (c) a shown hold that resets, announced crews, halls that cannot be destroyed; (d) two real AIs | **4** (was 3; medium confidence) |
| **3.1 Redcut** (Kiln, Redcut) | **The crowd or the crews, and the pit that wakes.** Kiln (Standard) in the south-west pit (start 2), which Landfall never used. The machines' AI holds the north-east pit (start 4, 4,525), Kiln's own foundry pit in 1.1. The central works' four crusher heads are neutral capturables placed beside the crushers (`u2050.obj.SolarTower`, team `works`), guarded by machine units about 2,260 from the start (S2). **Win:** own all four at once for 2:00, a shown countdown that resets. A Levy crowd claims a head in 30 s, contested by enemy infantry (`combat/claims.ts`). **Decision:** one big crowd that takes the heads one by one and wins every fight for them but runs hot in a long fight, or four small crowds that claim all four at once and break more easily. Ostrow names the trade in one line, and Claim Crews halves the claim. Heat becomes a cost the player chooses, not a rule the win depends on reading. **Twist:** the first claim wakes the north-west pit (start 1), Landfall's coalition base, quiet on the briefing map. The machines took it after Act 1's brown-out. Frames come out of its east gate (about 3,265 away, S2), announced 30 s ahead, and the hold now faces two ways. | (a) one crowd or four, and when to commit before the AI's no-rush ends; (b) the waking pit; (c) a shown hold that resets, announced frames, heads that cannot be destroyed; (d) partly: one AI | **4** (was 3; low confidence) |
| **3.4 Firebreak** (Kiln, Brightmesa) | **Burn four of six blocks, then keep them burning.** Kiln with the Firestorm general: Brand and Ember fire lasts twice as long, and Cinders lay strips of burning ground (`combat/kilnFire.ts`, `u2050.Field_KilnBurnField`). There is no fire that spreads in 2050, and the design no longer needs one. Kiln at start 1; the machines' AI at start 4 (4,400), across the farm, so its army crosses the farm to reach you. Six array blocks stand round the substation, about 700 out and set between the canyon mouths: neutral, killable targets (a stand-in structure until art line A's model). The two nearest are about 1,630 from the start and open, but the AI's army crosses them. Placed machine guards stand at the other four, about 2,300 and more from the start (S2). **Win:** four blocks down at once (`standing { team, atMost: 2 }`, or the team destroyed) before a shown "Farm online" clock: 16:00 Easy, 15:00 Normal, 14:00 Hard. Blocks and crews die to any damage, so the win never depends on reading fire. Fire is the tool that keeps working while the army moves on. **Twist:** at 7:00 MERIDIAN starts repairs. An Assembler crew walks from the substation yard to each burned block, and a crew that stands on the ruin for 30 s (a shown countdown) puts the block back (A5). Each block can be rebuilt once. Burning ground on a ruin kills a crew that stands in it: the firebreak the mission is named for. | (a) which blocks, and whether fire goes on the next block, the AI's army or a ruin; (b) the repair crews; (c) a shown clock, visible crews, a shown 30 s rebuild, and a win that does not need fire read; (d) partly: one AI | **4** (was 3; low confidence) |
| **4.2 Audit** (Null Directive, **now Saltreach**) | **Moves off Coldwater and becomes a stealth hunt from the detector's side**, 2.2 played from the other end. MERIDIAN's base is the north-west headland (start 1), where the machines woke in Lift. The Fray AI holds the south-east (start 3, 4,525). Four leased Reactors in the old town feed most of the player's power. Four Fray cells (a Fray script player: Jacks and Partisans, hidden while still) sit in the town, each inside a named fault area at least 1,500 from the start (S2); the briefing pans to each. **The rule:** any unit that stays 10 s in a fault area locates its cell on the radar (`areaHas.forSeconds`, then `pingStanding`), and an Audit, the mission's namesake detector, lets the army shoot it. Meanwhile the Fray AI sends Jacks to tap the leased Reactors on its own (`aiplayer/doctrine/taps.ts`). A tapped Reactor goes dark for spells and the player browns out; an Audit beside it marks the Tap, and a free Mite beside it flushes it (`tap/index.ts`). **Win:** all four cells destroyed. **Twist:** when the third cell falls, the last one breaks cover and runs for the Fray base along the shore road, announced. Caught, the mission is won. Home, a new objective opens, destroy the Hideout: a longer road, never a dead end. | (a) which fault first, and power spent on Audits and Mites or on the army (every unit draws power); (b) the player is the hunter while the Fray steal the power, then the runner; (c) named fault areas, radar pings, a tapped Reactor that visibly goes dark; (d) the Fray AI picks its own taps and routes | **4** (was 3; medium-low confidence) |
| **4.5 Hold the Load** (Null Directive, Hollowmere) | **Hold a network, not every point, for a bounded time.** MERIDIAN (the player's pick of general) at start 1 owns six grid nodes, one on each village green between two hamlets: placed Reactors, team `grid`. They are the player's power, so every node lost is a brown-out risk. **Win:** at the bell (20:00 Easy, 21:00 Normal, 22:00 Hard) at least three nodes are still the player's. **Loss:** fewer than three (`not owns { team: grid, count: 3 }`, A6). The three human sides are one team. Argent is the only skirmish AI (start 4, 4,400, `noRushMinutes` 6). Kiln and the Fray are script sides whose strikes come on a timetable from starts 3 and 5 (3,811, S2), each announced 45 s ahead with its target node and a camera pan; the nodes show on the radar (`pingStanding`). **Decision:** six nodes round the largest map, and three may be lost: which three to give up, where to stand, and when to raid Argent to blunt the one real AI. **Twist:** at 13:00 the three sides stop striking apart and hit one node together from three directions, named 60 s ahead: the alliance the finale is built on. One AI instead of three also shrinks the performance risk (the tick bench still runs here). | (a) which nodes to keep; (b) the joint strike; (c) every strike named before it lands, a bounded length; (d) partly: one AI | **4** (was 3; medium confidence) |

Considered and left at 3:
- **1.2 The Ford.** The spacing and Easy fixes make it fair, but it has no decision and its relief is known in advance. It is built and goes to the balance pass.

It is a sound 3, not below 3.

**Spacing, checked on the coordinates above.** Every hostile AI start is at least 3,800 from the player on a 6,000 map and 3,200 on a 4,800 map (S1). No lift places a hostile structure at the start: the halls, heads and blocks (rebuilt blocks too) are neutral (A6), and 4.2's Reactors and 4.5's nodes are the player's own. Every placed hostile group and every spawn area is at least 1,800 (6,000 maps) or 1,500 (4,800 maps) from the start, and twice its longest weapon range (S2). Nothing hostile reaches an idle player before 6:00 on Easy (S3): every AI's `noRushMinutes` is at least 6, 4.5's first scripted strike is at 6:00 or later, and every other turn (crews, frames, the runner) is set off by something the player does. The content coder may move a point up to 150 for passability, and the validator (A3) has the last word.

**Maps.** 4.2 leaves Coldwater for Saltreach, so no map carries more than three missions. Coldwater keeps 2.4 (the dams), 2.5 (the machine base) and the finale. Saltreach gets its second visit in another act and from the other side, with the town as the ground rather than Lift's escort roads. 3.1 stays on Redcut, its story home: it is fought from the south-west pit into the central works, which Landfall never used, and Landfall's own pit returns only as the twist. 3.4 stays on Brightmesa, because the solar farm is the mission. 4.5 stays on Hollowmere: Boot grows a base there, and Hold the Load spreads across its six village greens.

## 4. Engine additions

What exists (cited at `a2543e595`):
- **Conditions** (`packages/sim/src/mission/conditions.ts`): `holds` switch `:41`; `time :44`, `owns :46`, `teamDestroyed :54`, `playerDefeated :58`, `objective :60`, `flag :62`, `any :64`, `areaHas :66`, `timerDone :79`.
- **Actions** (`actions.ts`): `runAction :58`; `spawnTeam :60`, `orderTeam :64` (with `via`), `startTimer :69`, `powerCut :72`, `camera :75`, `objective :80`, `say :83`, `setFlag :86`, `end :89`; director record `DirectorState :16`.
- **Director** (`director.ts`): record `:23`, trigger loop `:35`, `writeHash :41`.
- **Handlers** (`handlers.ts`): `mission.timer :36` starts or restarts a timer but cannot clear one.
- **The gate on `mission.*` commands:** `core/world.ts:308`.
- **Types** (`packages/packs/src/mission.ts:34-58`). **Validator** lists (`missionValidate.ts:35-36`); its map context has bounds, a start count and a ground test, but no start positions (`:16-23`). The tool's `mapInfoOf` already compiles the start positions and drops them (`tools/content/lib/missions.ts:56`).

What section 3's later lifts lean on (cited at `485a4140d`, where A1 to A3 are built):
- **Objective structures** (`u2050.obj.*`): `body.immortal`, `unattackable` and `capturable`, so a hall or a crusher head can change hands but never be destroyed. The Solar Tower pays its holder 40 every 10 s (`autoDeposit`). Living objectives and their owners: `packages/sim/src/objectives/index.ts:85`.
- **Capture:** the Partisan's 6 s capture (`specialAbility/index.ts`) and the Levy's 30 s claim, contested by enemy infantry (`combat/claims.ts`).
- **Tap and flush** (`packages/sim/src/tap/index.ts`): a Fray Tap disables a structure in spells; a detector of the owner marks it (`tapDetected`); a free hacker of the owner flushes it. The skirmish AI runs its own tap missions (`aiplayer/doctrine/taps.ts`).
- **Jack override** (`combat/override.ts`): turns a `machine` to the Fray for a while, then back.
- **Kiln fire** (`combat/kilnFire.ts`, `u2050.Field_KilnBurnField`): burning ground with a lifetime that hurts enemies only. Nothing spreads.
- **Holds** (`mission/director.ts:19`, `:42`): the `forSeconds` record, today for `areaHas` only. **`owns`** (`conditions.ts:93`) counts by template only. **Mission objects** must belong to a player slot (`missionValidate.ts:139`, `:228`).

**For this landing:**

| # | Addition | Used by | Where | Hash and save |
|---|---|---|---|---|
| A1 | **`not { of: Condition }`** | Lift (secured waypoints, the quota loss) | types in `mission.ts`; a case in `holds`; validator | Pure and stateless. Nothing moves for a mission that does not use it. |
| A2 | **`areaHas.forSeconds`**: true once the inner test has held without a break for N seconds; reset the moment it fails. Optional `timer`, which names a declared shown timer: the director starts it when a hold begins and clears it when the hold breaks | Pine Recon (the uplink) | director record gains `holds: { trigger, index, since }[]`; `mission.timer` gains a clear (`seconds: null`) | **Risky (director hash and checkpoint).** The record and its hash bytes are written behind a tag only when a mission uses `forSeconds`, the way timers are (`state.ts`, act1 plan 1 row 14). Allowed only at the top level of a trigger's `when`, so the key is the trigger id plus its index. **Correctness trap:** the loop at `director.ts:35` stops at the first false condition (`every`), so a hold listed after a false condition would never reset. The director must update every `forSeconds` condition of an unfired trigger every tick, before the `every`. |
| A3 | **Spacing check (S1, S2)** in `validateMission` | all missions | `MissionMapInfo` gains `startPositions`; `MissionContext` gains `weaponRange(template)`, which `tools/content/lib/missions.ts` reads from the rules' objects and weapons | Validator only. No sim change. |
| A4 | **First-contact measure** in the headless host: the first tick a slot-1 object loses health | S3 checks | `apps/game/tests/campaign/missionHost.ts` | Test code only. |

**For Acts 2 to 4 (listed, built with the first mission that uses each):**

| # | Addition | Used by |
|---|---|---|
| A5 | `objects` with `later: true` and a `placeObjects { team }` action (`mission.placeObjects`, under the same director-only gate) | The Line's relays; 3.2's crossing Sentinels; 3.4's rebuilt blocks |
| A6 | **Neutral mission objects and `owns { team }`.** `objects` may have `owner: 0`: neutral, like the map's own objectives, so capturable and never hostile to the spacing check. `owns` takes exactly one of `template` and `team`; with `team` it counts the team's live, finished members the player owns now, so a captured member counts for its new owner. Types in `mission.ts`; the validator's owner and `owns` checks; the `owns` case in `holds`. `createObjects` (`place.ts`) already creates for any owner. Pure and stateless: nothing moves for a mission that does not use it. | 2.4's halls, 3.1's crusher heads, 3.4's blocks, 4.5's nodes |
| A7 | **`forSeconds` and `timer` on `owns`**, with A2's meaning and limits: top level only, reset the moment the test fails, the shown timer started and cleared with the hold. The director's `timedArea` test widens to `owns`; the record, its hash tag and its checkpoint field are A2's, unchanged. **Risky, like A2:** A2's tests (the exact tick, the reset, a hold after a false condition, a save mid-hold) run again for `owns`. | 2.4's and 3.1's holds |

Rejected:
- **Repeat triggers** for the uplink. They are more general, but every trigger then needs re-arm rules, and the save state grows for every mission.
- **A `convoy` action** that walks a route under a condition. It is shorter JSON, but it is a second order system beside `orderTeam`. Lift's legs are plain triggers instead.
- **Path length** instead of straight lines in the spacing check. Use the straight-line number. Two reasons: the straight line is a lower bound and needs no search, and the probe's `ProbeSearch.length` is not in world units as its comment says. On Hollow Pines it gave 525 for a route whose points add up to 1,050, against a straight line of 982 (`packages/sim/src/path/probe.ts:23`). That comment should be corrected separately.

## 5. Build plan

### 5.1 Work units and tracks

All work happens on `track/campaign3`. There is one contract unit, then three tracks, and no two tracks edit the same file.

| Unit | What | Files owned | Seat and risk | Done when | Depends on |
|---|---|---|---|---|---|
| **WU0 Contract** | Types for A1 and A2 (`not`, `forSeconds`, `timer`, the timer clear) and `MissionMapInfo.startPositions`; format doc | `packages/packs/src/mission.ts`, `packages/packs/src/index.ts` exports, `packages/packs/tests/missionCompile.test.ts`, `packages/sim/src/contracts.ts`, `docs/formats/mission.md` | coder · ordinary | Typecheck green. Every committed mission compiles to the same hash. Frozen gate green with no hash moved. | none; **lands first** |
| **Track S, sim** | A1 and A2 in the director and handlers; sim tests | `packages/sim/src/mission/**`, `packages/sim/tests/mission/**`, `packages/sim/tests/persist/conformance.test.ts`, `packages/sim/scenarios/synthetic/mission-*.json` | coder · **risky**: verifier | Section 5.2 sim tests green. Break-the-protection and mutation shown red, then green. **Hash-neutral:** every recorded scenario and test save passes unchanged, including the five mission probes. | WU0 |
| **Track B, Landfall, Ford and the spacing rule** | Landfall on Redcut (file, words); Ford's first-wave timer and Easy retune; A3 validator rule and its tests; A4; Landfall and Ford headless tests; their probes re-recorded | `content/campaign/act1/landfall.json`, `ford.json`, `content/campaign/words/landfall.md`, `ford.md`, `packages/packs/src/missionValidate.ts`, `packages/packs/tests/mission.test.ts`, `tools/content/lib/missions.ts`, `apps/game/tests/campaign/landfall*`, `ford.headless.test.ts`, `missionHost.ts`, `missionDriver.ts`, `packages/sim/scenarios/u2050/mission/landfall-probe.json`, `ford-probe.json`, `apps/game/tests/theme2050/campaignWiring.test.ts` and `campaignAct1.test.ts` (their stub map list names First Light for Landfall) | coder · ordinary | Landfall and Ford headless green when run alone. Validator tests green. | WU0. Needs no Track S code. |
| **Track C, Pine Recon and Lift** | Both mission files and words; the Lantern and convoy drivers; headless tests; probes re-recorded | `content/campaign/act1/pine-recon.json`, `lift.json`, `content/campaign/words/pine-recon.md`, `lift.md`, `people.md`, `apps/game/tests/campaign/pine-recon.headless.test.ts`, `lift.headless.test.ts`, new `pineReconDriver.ts` and `liftDriver.ts`, `packages/sim/scenarios/u2050/mission/pine-recon-probe.json`, `lift-probe.json` | coder · ordinary | Both headless files green when run alone. | WU0 to write the files; Track S landed before the headless runs |
| **WU-Z, spacing on** | Switch the "all committed missions pass S1 and S2" test on | `packages/packs/tests/mission.test.ts` (Track B's file, after B and C land) | Track B's coder | `npm run content -- check` green on all five | B and C landed |

**Order:**
1. WU0.
2. S, B and C in parallel.
3. C's headless runs start when S lands. The verifier audits S while they run.
4. WU-Z.
5. A tester walks through all of Act 1 on the track tree.
6. The merge owner merges to main, logs section 7's decisions, and runs `scripts/deploy-dev.sh` so solar.io can play the reworked Act 1.

WU-Z comes last because the rule fails today's Pine Recon and Lift. Switching it on before C lands would leave the content check red on the track.

**Hash rules:**
- Track S moves no recorded hash.
- Each mission whose content changes re-records only its own probe scenario, in its own commit, with the event log compared against the old one.
- The Landfall compiled-hash pin in `missionCompile.test.ts` is updated in Track B's Landfall commit, after WU0 has landed.
- Anything else that moves a recorded hash is a fault. Stop and fix it.

### 5.2 Tests (what must be true)

**Riskiest surfaces, so test them hardest:**
- the director's record and `writeHash` (every mission save);
- `validateMission`, which gates the content check for all missions;
- Lift's leg triggers, where a missed one strands a convoy.

**Sim (Track S):**
- `not` gives true and false on hand-built state.
- `forSeconds`:
  - true on exactly the tick the hold reaches N seconds;
  - resets when the team leaves and re-enters;
  - **updates even when listed after a false condition** (the `every` trap);
  - a checkpoint saved mid-hold restores and completes on the same tick;
  - the shown timer appears when a hold starts and is cleared when it breaks.
- **Break the protection:** a player-sourced `mission.timer` clear is refused with `missionOnly`. With the gate removed (`core/world.ts:308`) the test fails; show it red.
- **Mutation:** dropping `holds` from the checkpoint fails the restore hash.
- **Hash neutrality:** all synthetic, Zero Hour and u2050 scenarios and the test saves pass unchanged.

**Validator (Track B):** the five committed missions pass. Each broken variant is refused, naming the field it is in:
- Landfall on First Light (a map below 3,200);
- a hostile AI start 2,000 from the player on a 3,200 map (S1);
- a hostile spawn area 900 from the start (S2);
- a Pyre group placed 700 from a no-base drop (S2, twice the range).

**Mission headless** (`apps/game/tests/campaign/<id>.headless.test.ts`, slow list). For each mission:

| Mission | Win | Loss | Other checks |
|---|---|---|---|
| **1.1** | Easy: autopilot plus driver, inside 30 minutes, with the surge firing | Hard idle: base lost | Idle Easy to 6:00: no slot-1 damage (S3). The probe is spawned at 7:00 on Easy. |
| **1.2** | Easy: inside **20** of 25 minutes (the retune) | Hard idle: base lost | Idle: no damage before 3:00. |
| **1.3** | Easy: the Lantern driver | **Air only:** the aircraft fly to every position and **the run ends lost at dawn** (the exploit cannot return). Lantern killed (`debug.kill`): lost on the next tick. Hard idle: lost on the exact dawn tick. | **The squad matters:** on Easy and Normal the squad reaches battery A with at least 75% of its Wardens alive. Save and load mid-uplink. |
| **1.4** | Easy: driver, with convoy A on the bridge road and B and C on the headland road after the wake, at or above quota | Idle: lost at the "Last ship" tick. Trucks killed below quota (`debug.kill`): lost on the next tick. | **Idle Easy: no truck ever leaves the quay.** A driver that secures only the causeway: the convoy stops there and goes no further. |
| **1.5** | unchanged | unchanged | Passes the validator's spacing check. |

**Frozen-gate guard:** the five probe scenarios (`packages/sim/scenarios/u2050/mission/`), re-recorded only for the changed missions (5.1).

**Browser walkthrough** (tester; QA server on ports 7120 to 7139; Agent Brave; real clicks). solar.io's own play is the real test. For each mission, its signature moment:
- **1.1:** taking the cannon, then the surge timer and the power going dark on both sides.
- **1.3:** the uplink countdown, and a shell dying over the Lantern.
- **1.4:** a convoy waiting at an unsecured waypoint, then moving once it is secured; the machines' wake.
- **1.2:** the first wave after 3:00.

Then:
- `window.__tips.missing()` is empty;
- the results are logged to `logs/verification.log`.

### 5.3 Gates (AGENTS.md "When to run what")

- **While fixing:** `npx vitest run` on the touched or failing files, plus `npm test` on hoth.
- **Before each unit lands on the track, and before the track lands on main:** commit, then `scripts/gate-remote.sh HEAD frozen` on kamino, plus `npm test` on hoth green (or `scripts/gate-remote.sh HEAD fast` when hoth is loaded). No per-track full run; the full suite runs nightly on main.
- **The slow list is not in frozen or fast,** so each mission's headless file is run by itself and the result logged.
- **Track S:** the verifier, plus the break-the-protection and mutation proofs shown red, then green.

### 5.4 Estimate (agent hours)

| Unit | Hours |
|---|---|
| WU0 | 0.5 |
| Track S (with the verifier) | 2.5 |
| Track B (Landfall on a new map with tuning 2.5, Ford 0.5, validator rule 1) | 4 |
| Track C (Pine Recon 2, Lift 3: the most triggers and the longest runs) | 5 |
| WU-Z | 0.25 |
| QA walkthrough | 1 |
| Merge and dev deploy | 0.5 |
| **Total** | **about 14** |

The critical path is WU0, then S, then C's headless runs, then WU-Z and QA, then the merge: **about 8 hours of wall time**, plus waits in the kamino queue. The uncertain part is Lift. If a leg strands a convoy in a headless run, it costs a round of tuning.

**Assumptions the build must confirm, not trust:**
- The Lantern's laser stops enough shells on Hard, with three Pyres per battery. If not, Hard gets two Pyres and a bigger guard.
- The Easy Kiln AI does not take the Redcut cannon before about 5:00. If it does, the player retakes it, and the hint says how.
- `powerCut` on a Kiln slot darkens Kiln's powered structures. `sabotagePower` is not faction-specific (`packages/sim/src/player/economy.ts:270`).
- Darts cross the Saltreach swing bridge as a column without jamming.

## 6. Ratings

| # | Mission | Before | After | Change |
|---|---|---|---|---|
| 1.1 | Landfall | 2 | **4** | Redcut Quarry; the haul-yard choice; the surge window (2.1) |
| 1.2 | The Ford | 3 | 3 | First wave at 3:00 or later; Easy retuned |
| 1.3 | Pine Recon | 1 | **4** | The Lantern's uplink and umbrella; the relocating battery (2.2) |
| 1.4 | Lift | 2 | **4** | Secured waypoints, two roads, a quota, the machines' wake (2.3) |
| 1.5 | Dark Harbour | 4 | 4 | Passes the standard |
| 2.1 | Five Fingers | 4 | 4 | |
| 2.2 | Rail Ghosts | 3 | **4** | Timetable raid, readable detection, the armoured train (3) |
| 2.3 | Burned Out | 4 | 4 | |
| 2.4 | Turbine Hall | 3 | **4** | Any three of six dam halls held at once; repair crews at the safe halls (3) |
| 2.5 | Contagion | 4 | 4 | |
| 3.1 | Redcut | 3 | **4** | Second visit to Redcut, at the central works; one crowd or four; the north-west pit wakes (3) |
| 3.2 | Iron Tide | 3 | **4** | Any three crossings; the clock resets on each; the relay at half time (3) |
| 3.3 | The Line | 2 | **4** | Replaced: a pursuit with the Forge Crawler (2.4) |
| 3.4 | Firebreak | 3 | **4** | Four of six blocks; repair crews, and burning ground on the ruins (3) |
| 3.5 | Deep Bore | 4 | 4 | |
| 4.1 | Boot | 4 | 4 | |
| 4.2 | Audit | 3 | **4** | Moves to Saltreach; a hunt for hidden Fray cells while they tap your power (3) |
| 4.3 | Lien | 4 | 4 | Enemies on non-adjacent starts |
| 4.4 | Blackout | 4 | 4 | |
| 4.5 | Hold the Load | 3 | **4** | Keep three of six nodes to the bell; timetabled strikes, then a joint one (3) |
| F | Restore | 4 | 4 | |

**At 4 or 5: 20 of 21** (it was 9; 15 with the first two lifts). **Below 3: none.** Sixteen of the 20 are design estimates, and 3.1 and 3.4 are the two most likely to fall back to 3 once played. The JSON, with each mission's basis and remaining issues, is `docs/plans/campaign-ratings.json`, in the same shape as the ratings page's file.

## 7. Decisions to log in `docs/decisions.md` at merge

- The spacing standard (S1, S2, S3), and no campaign mission on a map narrower than 3,200.
- Landfall on Redcut Quarry. First Light leaves the campaign and stays the first-game map.
- Pine Recon: only the Lantern marks; aircraft never count.
- Lift: convoys enter only secured waypoints; a quota instead of a convoy loss.
- `not` and `areaHas.forSeconds`, with bytes present only when used.
- 3.3 The Line becomes a pursuit.
- 2.2, 2.4, 3.1, 3.2, 3.4, 4.2 and 4.5 changes recorded in the design table; 4.2 moves from Coldwater Basin to Saltreach.
- Ratings: no 5 on paper.
