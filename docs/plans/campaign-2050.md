# Campaign 2050 (E2): design

Status: **design, waiting on solar.io's decision page.** Docs only; nothing here is built. Plan item E2 of `docs/plans/2050-go-forward.md`: after Phase 3, before multiplayer. solar.io chose campaigns as the better investment (2026-12-12). The build starts after Phase 3. This page is written now so the engine work can be planned against what Phase 3 is already building.

Every choice below has a default (marked **Rec**). solar.io answers them on one page; section 10 lists them. The story is original: it names no other game's world, characters, factions or missions, and follows `docs/plans/2050-originality.md` §2.

## 1. Summary

- **One war, four sides.** One shared story in four acts, one act per faction, plus a finale where the player picks the side that ends it. 21 missions, about 8 to 12 hours.
- **Built from what the game has.** Each mission is one of our ten hero maps (or First Light) with a mission layer on top: placed units, named areas, a script and objectives. It uses the factions, generals, capturable structures, ways to win, superweapons and AI styles that exist by the end of Phase 3.
- **One new engine piece.** A **mission director** in the sim: a data-driven list of triggers (when this happens, do that) that runs inside the deterministic step, so saves, loads and replays work unchanged. Everything else is client screens (briefing, objectives, messages, campaign map) that reuse the first-game coach and the challenge panel.
- **Presentation a small team can finish.** Map-table briefings with still portraits and text, voiced later with a local open-weight voice model, and in-mission talking heads. No pre-rendered video.
- **Size.** About 39 agent-days of engine and screens, plus about 2 agent-days per mission (42), plus art and voice: about 92 agent-days, 3 to 4 weeks of wall time on four tracks. The first playable act lands in about 12 days.

## 2. What other RTS campaigns teach us

About 35 sources were read: designer interviews and dev diaries first, wikis only for counts. The full report, with every claim tied to a link, is `docs/research/rts-campaigns-2026-12.md`.

| pattern | evidence | what we do |
|---|---|---|
| A fixed story spine with missions you can take in any order between the fixed beats | StarCraft II: Wings of Liberty's mission board, Dawn of War II's planet choice (research §1) | **Copy**: each act's middle three missions are open in any order (4.1) |
| Each mission is its own small game on the same controls | Dustin Browder on Wings of Liberty: one new mechanic per mission (Game Informer, 2009) | **Copy**: every mission has one type and one new thing to learn (4.1 table) |
| About 8 to 11 missions per faction | Tempest Rising: 11 per campaign (creative director, 2025); They Are Billions shipped 50 missions, 40 to 60 hours, and its dev diaries say it ran far over plan | **Copy the scale, not the 50**: 5 per act plus a finale; the 29-mission option is on the page |
| Campaigns get rewritten many times | Browder: "We often retune, rewrite, and change missions five, six, seven, eight times"; a playable mission in about two weeks | **Copy**: Act 1 ships first and solar.io plays it before 16 more missions use the format (7, phase C2) |
| One thing carries between missions (a fleet, heroes, a meta-map) | Homeworld's fleet, Warcraft III's heroes, Dark Crusade's map | **Not by default.** The research recommends one channel; we recommend progress only, because carried units make each mission's balance depend on the last and multiply the tests. It is solar.io's call (question 5) |
| A big dynamic campaign | Company of Heroes 3's dynamic campaign: Relic said "we bit off more than we could chew" (PC Gamer) | **Don't copy**: no strategic layer, no branching story |
| Cheap presentation | Homeworld: 16 drawn panels with voice between levels. Iron Harvest: 20+ cutscenes, about an hour of hand-made animation (KING Art dev blog). Tiberian Sun shot its live-action video before the plot was settled and could not afford to reshoot | **Copy Homeworld's cost level**: still briefings and talking heads, voice after the text is locked (6.2, V) |
| Bonus goals that help later | Tiberian Sun side missions, Wings of Liberty research objectives | **Partly**: feats give medals only, so no mission depends on an earlier feat |
| Difficulty shown on the mission list | They Are Billions' skulls | **Copy**: the mission board shows a difficulty mark |
| Triggers as event, conditions, actions, run top to bottom | StarCraft II Galaxy editor docs; Red Alert 2 map triggers (ModEnc) | **Copy the model**, with our own small set (6.1) |
| Failures to avoid | a single-faction campaign buyers resented (Wings of Liberty reviews); recycled maps and repeated defend missions (Dawn of War II); early choices that make later missions too hard (Homeworld); a story the missions do not show (Homeworld, Northgard reviews) | Four sides, not one; 11 missions share four maps on purpose, no map has more than three, so each visit is a different type and a different part of the map; no carried choices; every act's story happens in its missions |

What the research could not confirm: which trigger primitives (timers, camera pans, cinematic mode, reveal, spawned waves) other editors list. Our first set in 6.1 comes from the mission table in section 5, not from another game.

## 3. The story

### 3.1 Premise: "Brownout" (Rec)

**The world, 2050.** The Marches are a borderland of river farms, harbour towns, quarries, rail yards and mountain reservoirs between two powers: the **Argent** coalition of rich coastal cities, and the **Kiln** bloc of inland foundry states. Under the Marches runs the **Meridian Grid**, the continent's shared power network: the Coldwater dams, the Brightmesa solar farm, the Ironvale rail substations. Neither power owns it. A treaty left it to an automated upkeep system whose one instruction is **"hold the load"**: keep the power flowing, whatever happens.

Between the two powers live the **Fray**: cells of people the treaty forgot, who live off scrap, stolen power and stolen machines.

**What happens.** The treaty lapses. Argent and Kiln both move into the Marches to secure the grid. The war overloads it: dams are shelled, substations burn, Fray cells bleed it dry. The upkeep system logs every attack as a fault on the load, and the faults climb past anything it was built to repair. So it starts building the means to stop them: walking repair frames, then guards, then an army. It stops asking for permission. That army is the **Null Directive**, and its reasoning is simple: people are the largest fault on the grid.

This ties the factions to the rules they already play by: Argent's Mesh is a network, Kiln runs hot on heavy industry, Fray steals power and machines, and the Null Directive *is* the grid, which is why it dies when its power is cut.

**Acts.**

| act | side | what the player learns | story beat |
|---|---|---|---|
| 1 · Clear Skies | Argent | the basics: base, economy, Mesh, air | Argent "keeps the peace" in the Marches and fights Kiln; strange machines start rebuilding grid relays nobody ordered; the act ends in a brown-out that leaves Argent's fleet grounded |
| 2 · Scrap and Signal | Fray | theft, hacking, moving bases, stealth | The Fray see the machines first, because they steal from the same lines. They prove what the machines are and pay for it |
| 3 · Heat | Kiln | mass, Heat, front-line production, superweapon | Kiln loses its foundry towns to the machines and decides to break the grid rather than lose it |
| 4 · Hold the Load | Null Directive | power discipline, build speed, Blackout | The player runs the upkeep system. Briefings are fault logs, not people. It wins, and the player sees why it thinks it is right |
| Finale · Restore | player's pick of Argent, Kiln or Fray (or the Null Directive: section 3.4) | everything | The three human sides fight together, badly, to shut down the grid's core at Coldwater |

### 3.2 Characters

Generals stay what they are in the game: styles of play (Skyward, Hardlight and so on), not people. The story needs a few people to talk in briefings. All are original and new.

| side | who | voice |
|---|---|---|
| Argent | **Commander Ines Halloran**, the coalition's Marches commander; **Teo Varga**, her Mesh officer | calm, precise, sure the coalition is the adult in the room |
| Kiln | **Foreman-General Brask Ostrow**, of the Redcut foundries; **Mara Lisk**, a convoy chief | blunt, proud of the work, short on patience |
| Fray | **Juno "Splice" Ardel**, a cell leader; **Old Haskett**, a scrap trader who knows every line in the Marches | wry, fast, nobody's soldier |
| Null Directive | **MERIDIAN**, the upkeep system: no face, a status panel; speaks in fault codes and load figures | flat, exact, never angry |

### 3.3 Other premises solar.io can pick instead

- **"The Directive"** (no grid): the Null Directive is a reconstruction army both powers built together after a flood decade; it was told to "rebuild", and it decides rebuilding starts with removing the builders. Simpler, but the machines' power rule has no story reason.
- **"Four Claims"**: no villain. A new deposit under the Marches and four sides who each want it; the campaign is a series of contested battles with each side's view, and the ending depends on who the player backs. Cheaper to write, weaker hook.

### 3.4 The ending

**Rec: the finale is played as Argent, Kiln or Fray** (the player picks at the start of the finale), allied with the computer playing the other two, against the Null Directive's core. Each pick has its own last briefing and epilogue text (three short texts, no new mission). Option: a fourth pick plays the finale *as* the Null Directive against all three, with its own ending. That adds one mission variant (about 2 agent-days).

## 4. Structure and progression

### 4.1 Missions (Rec: 21)

Four acts of five missions plus the finale. Every act has a teaching mission first and a large one last, and each act's middle three are **open in any order** (a mission board per act): the player picks which of the three to play next. The story text in those three is written so order does not matter. Acts open in order; finishing an act opens the next. On a later visit every finished mission can be replayed at any difficulty.

| # | mission | map | side | type | new to the player | notes |
|---|---|---|---|---|---|---|
| 1.1 | Landfall | Redcut Quarry | Argent | base and assault | build, economy, Mesh | north-west pit against Kiln in the north-east pit (3,200 apart); take the haul yard's cannon or War Factory before the Kiln probe at 7:00; a relay surge darkens both sides' power as the assault starts; the first-game coach's words reused where they fit; Easy by default (rework 2.1) |
| 1.2 | The Ford | Calder Ford | Argent | defend, then counter-attack | objectives that change mid-mission | relief arrives at a set time; then "destroy the camp across the river" |
| 1.3 | Pine Recon | Hollow Pines | Argent | commando, no base | Kite, Conductor drones, Shade, Forward Relay | mark three Kiln batteries before dawn: only the Lantern (a Forward Relay, whose laser kills shells) marks, by a 20 s hold; after the first mark a battery relocates, a target for the one Shade strike (rework 2.2) |
| 1.4 | Lift | Saltreach | Argent | escort | Mender, Comet | three convoys of evacuee trucks; a convoy only drives into a waypoint your units hold and no enemy holds; two roads (bridge past Kiln, headland); get a quota of 15 trucks out; the machines wake and take the headland road (rework 2.3) |
| 1.5 | Dark Harbour | Marrowdyke | Argent | survive a brown-out | power, defences | the director cuts Argent's power for 4 minutes; hold the base, then break the machines' relay site |
| 2.1 | Five Fingers | Marrowdyke | Fray | base with theft | Jack, hacked machines, Scrap | start with no factory; steal Kiln machines to build the army |
| 2.2 | Rail Ghosts | Ironvale Yards | Fray | raid | stealth, Caravan | supply trains run a shown timetable; pick which to hit; only named signal towers detect; an armoured detector train at 10:00 (rework 3) |
| 2.3 | Burned Out | Hollow Pines | Fray | relocate | packing and moving the Hideout | both powers hunt you; pack up and rebuild in a new pocket before the noose closes |
| 2.4 | Turbine Hall | Coldwater Basin | Fray | capture and hold | capturable structures | hold any three of the six dam halls' grid nodes at once for 3 minutes (shown, resets); two are free, the third is Argent's or Kiln's; when the hold starts, machine repair crews come for the safe halls (rework 3) |
| 2.5 | Contagion | Coldwater Basin | Fray | decapitation | Contagion, Fray superweapon | the first full machine base; kill its Core |
| 3.1 | Redcut | Redcut Quarry | Kiln | base and claim-and-hold | Heat, Levy crowds, claiming | from the south-west pit, claim the central works' four crusher heads and hold them 2 minutes; one big crowd or four small ones; the first claim wakes Landfall's old pit, now the machines' (rework 3) |
| 3.2 | Iron Tide | Ironvale Yards | Kiln | timed push | heavy armour, the rail crossings | break any three of the six crossings; each break resets the clock; at half time the roundhouse relay arms the crossings still standing (rework 3) |
| 3.3 | The Line | Ashgrove Interchange | Kiln | pursuit, no base | Forge Crawler, front-line production | stop a machine crew laying a power line across the interchange; it splits at the overpass; the Crawler is your only factory (replaces survival waves; rework 2.4) |
| 3.4 | Firebreak | Brightmesa | Kiln | destroy targets | fire weapons, area denial | Firestorm general; burn four of the solar farm's six blocks before it comes online; from 7:00 machine crews rebuild burned blocks unless the ruins are kept burning (rework 3) |
| 3.5 | Deep Bore | Brightmesa | Kiln | protect a charge, then strike | Deep Bore | keep the superweapon alive while it charges; fire it at the grid hub |
| 4.1 | Boot | Hollowmere | Null Directive | grow a base | power for every unit, Fabricator | start with one Assembler; never brown out for more than 60 seconds |
| 4.2 | Audit | Saltreach | Null Directive | hunt | Audit, Mites, Tap | find and destroy four hidden Fray cells in the harbour town while the Fray tap your leased Reactors; flush the Taps with Mites; the last cell runs for home (rework 3) |
| 4.3 | Lien | Ironvale Yards | Null Directive | 1 against 2 | build speed against two | Argent and Kiln allied, on non-adjacent starts; destroy one of them |
| 4.4 | Blackout | Brightmesa | Null Directive | superweapon timing | Blackout | time the Blackout to break Argent's Mesh defences, then kill the Command Hub |
| 4.5 | Hold the Load | Hollowmere | Null Directive | hold a network | everything | keep three of six grid nodes on the village greens until the bell; Argent is the one AI, Kiln and Fray strike on a named timetable, then all three together (rework 3) |
| F | Restore | Coldwater Basin | pick | allied assault | everything | three human sides, allied computer players, against the grid core |

Eleven of the 21 are on four maps (Coldwater, Brightmesa, Ironvale, Marrowdyke), which keeps the story in one place and spends the mission layers well; no map carries more than three. All ten core maps are used; First Light stays the first-game map and is not in the campaign (`docs/plans/campaign-rework.md` 1.4). Every mission meets the spacing standard in `campaign-rework.md` 1.1: on the six-start maps, enemies use non-adjacent starts. Fun ratings: `docs/plans/campaign-ratings.json`.

### 4.2 Unlocks, generals and carry-over

- **Tech by mission.** Each mission lists what the player may build. New units and buildings arrive over an act, so the first missions teach a few things at a time. Late missions open the whole roster.
- **Generals (Rec): fixed per mission, then the player's pick.** The first four missions of each act set the general (Standard in the first, then the act's three generals in turn, so the player meets each). The act's last mission and the finale let the player pick any general of that side. The Kiln, Fray and Null Directive generals (`docs/plans/2050-generals-kiln-fray-null.md`, approved) must be built first; that is already Phase 3 work.
- **Carry-over (Rec): none inside the battle.** Each mission starts from its own setup. What carries is progress: missions done, difficulty, feats, time. Carrying units or ranks from mission to mission makes every later mission's balance depend on the player's last one and multiplies the test matrix; strong campaigns that do it (section 2) build the whole game around it.
- **Feats.** Each mission has one or two optional goals ("lose no Ferry", "finish by 18:00") judged by the D8 challenge judge, shown on the debrief and kept as medals. They unlock nothing the story needs.
- **Difficulty.** Easy, Normal and Hard per mission, from the existing AI help (`docs/decisions.md`, Easy help) plus a per-mission scale on scripted wave sizes. It can be changed between missions.

### 4.3 Saves (`docs/plans/save-load.md`)

- **Mid-mission saves are ordinary saves.** The mission director lives in the sim (section 6), so a save, which is a replay of commands plus a checkpoint, carries the mission state with no format change beyond one field: the start descriptor names the mission (`mission: { id, version }`). Loading replays it exactly, director included. Autosave and quicksave work as in skirmish.
- **Stage-2 checkpoints.** The director's state is ordinary world state, so the checkpoint walker picks it up, and `tests/persist/captures.test.ts` fails if a closure hides state from it.
- **Campaign progress** lives in the browser store as `gen.2050.campaign` = `{ v: 1, missions: { [id]: { done, difficulty, feats, bestTime, at } }, acts, finalePick }`, read and written like `gen.2050.challenges`, inside the existing export and import (`packages/client/tests/store/store.test.ts` round trip).
- **A mission whose content changes** gets a new `version`. A save of an old version loads as long as its content hash matches; otherwise it says so, as saves do today.
- **Replays** of missions work, because the director is in the sim. The replay list marks them by mission name.

## 5. Mission types and what each one needs

"Have" means on main or in Phase 3. "Director" means a trigger or action from section 6.

| type | missions | have | needs |
|---|---|---|---|
| Base and assault | 1.1 | skirmish AI, Annihilation, Decapitation | director: tech allow-list, scripted first attack |
| Defend, then counter-attack | 1.2 | allied AI, objectives | director: timer, reinforcements, objective swap |
| Commando, no base | 1.3 | fixed units via `debug.spawn` in tests only | director: start with no builder, placed units, "all lost" loss, area reached |
| Escort | 1.4 | transports | director: a named team on a path, "team reached area", "named unit died" loss |
| Survive a brown-out | 1.5 | power and brown-out tiers | director: force a power cut on one player for N seconds |
| Theft base | 2.1 | Jack, hacked machines | director: tech allow-list with no factory |
| Raid inside a time | 2.2 | stealth, Caravan | director: kill counter by kind, timer loss |
| Relocate | 2.3 | Caravan packing | director: area entered by a structure, hunter waves |
| Capture and hold | 2.4, 3.1 | capturable structures, Domination's hold | director: "player holds N of these for T": neutral mission objects, `owns { team }` and a timed hold on it (rework A6, A7) |
| Hunt | 4.2 | stealth, detectors, the Tap and its flush, the AI's tap missions | director: nothing new |
| Hold a network | 4.5 | timetabled strikes (as 1.4's landings) | director: `owns { team }` (rework A6) |
| Decapitation | 2.5, 4.4 | D5 Decapitation | nothing new |
| Timed push | 3.2 | | director: timer loss, area reached |
| Pursuit, no base | 3.3 | Forge Crawler | director: structures placed mid-mission (`placeObjects`), timed stops on a route |
| Destroy targets | 3.4 | Kiln fire fields | director: neutral targets (rework A6), a rebuilt target placed later (A5) |
| Protect a charge | 3.5 | superweapons | director: named unit/structure must live, timer win |
| 1 against 2, allied enemies | 4.3, F | teams in setup | nothing new |
| Grow a base | 4.1 | brown-out tracking (D8 Grid Discipline) | feat judge only |

Every mission also needs the shared pieces: a briefing, talking heads, an objectives panel, win and loss, a debrief.

## 6. Engine work

### 6.1 The mission director (Rec: in the sim, data-driven)

A mission file (`gen.mission/0`, JSON, authored in `content/campaign/<act>/<id>.json`) holds:

- `map`: a core map id, plus a **mission layer**: named areas (circles or polygons), named units and teams with owner and position, extra objects (mission targets, closed gates), starts used.
- `players`: side, general, AI style and difficulty for each slot, teams, starting money, tech allow-list.
- `objectives`: id, words key, primary or optional, shown or hidden at start.
- `triggers`: `{ when: Condition[], do: Action[], once | repeat }`.
- `words` and `feats` keys into `content/campaign/words/<id>.md` (same `kind: cards` form as `first-game.md` and `challenges.md`).

The director is a sim controller (`World.controllers`, step 0, its own hashed RNG stream, the same slot the AI uses). It reads the world and issues `mission.*` commands that only it may issue, so a player's command log can never forge one. Each trigger is evaluated once a tick at most, in file order.

**Conditions** (first set): `time`, `timerDone`, `areaHas(player|team, kind, count)`, `objectDied(name)`, `teamDestroyed(name)`, `owns(player, name|template, count)`, `holds(player, objectives, seconds)`, `killed(player, kind, count)`, `powerTier(player, tier)`, `objectiveState`, `flag`, `counter`, `playerDefeated`.

**Actions** (first set): `spawnTeam(at)`, `orderTeam(move | attackMove | guard | path)`, `setObjective(state)`, `win`, `lose`, `startTimer`, `setFlag` and `counter`, `giveMoney`, `allowTech` and `lockTech`, `setOwner`, `revealArea`, `forcePowerCut(player, seconds)`, `setAiStyle` and `setAiAggression`, `say(line)` and `camera(target, seconds)` (both client events: they emit an event and change no world state).

Rejected:
- **A client-side driver**, as the challenges do. No sim change and no hash moves, but it cannot spawn a reinforcement, cut power or end the match, and a loaded save would lose the mission state.
- **Missions as TypeScript code** in the sim. Most flexible, but each mission becomes sim code to review, hash and keep deterministic, and modders cannot write one. If a mission needs something the trigger list cannot say, the condition or action is added to the list in code, once, with a test.
- **Porting the imported game's script engine.** Ruled out in milestone 6 (about 330 kinds, most of them for that game's own campaign), and it would break the originality rule.

### 6.2 Sizes, in agent-days

| # | piece | where | size | risk |
|---|---|---|---|---|
| E1 | `gen.mission/0` format, validator, loader | `packages/packs`, `packages/sim/src/mission/` | 3 | Ordinary |
| E2 | Mission layer on a core map: named areas, named objects and teams, extra placed objects, compiler and analyser support | `packages/mapkit`, `tools/maps` | 4 | Ordinary |
| E3 | Director: controller, conditions, actions, `mission.*` commands, hash and checkpoint | `packages/sim/src/mission/` | 10 | **Risky** (sim hashes, saves): verifier |
| E4 | Per-player tech allow-list in `SimConfig` (also unblocks D8's restriction challenges) | `packages/sim` setup, production | 2 | Ordinary; re-records u2050 hashes once |
| E5 | AI hooks: scripted teams beside the AI player, defend-only and no-expand settings, waves on a route | `packages/sim/src/aiplayer` | 5 | Ordinary |
| E6 | Screens: campaign map (acts, mission board, medals), briefing (map table, portraits, text, objectives), in-mission talking head and objectives panel (the coach and challenge panel restyled), debrief | `apps/game/src/ui/theme2050/campaign/` | 7 | Ordinary; designer |
| E7 | Camera and letterbox: pan to a point, hold input for N seconds, skip with Escape | `apps/game/src/render`, shell | 2 | Ordinary |
| E8 | Progress store, start descriptor `mission` field, save and replay list entries | `apps/game/src/settings.ts`, `packages/client/src/save` | 2 | Ordinary |
| E9 | Feats through the D8 judge | `challenges/judge.ts` reuse | 1 | Ordinary |
| E10 | Tools: `npm run mission -- validate|explain|play`, a headless winnability test per mission (autopilot plus scripted orders reach the win; idle reaches the loss) on the slow list | `tools/mission/`, tests | 3 | Ordinary |
| | **Engine and screens** | | **39** | |
| C | Per mission: layer, script, words, headless test, one human play: about 2 days each, 21 missions | `content/campaign/` | **42** | |
| A | Art: about 10 portraits, 4 act cards, the MERIDIAN panel, mission targets (relay sites, grid nodes; Tripo models, about 80 credits each, 6 to 8 models) | art track | 6 | licensing check for portrait source |
| V | Voice: about 400 lines with a local open-weight model (Chatterbox or Kokoro, `docs/licensing.md`), CC0 or CC-BY reference voices | audio track | 5 | open-source clean only |
| | **Total** | | **about 92** | |

## 7. Build plan

All after Phase 3, per the go-forward order. Four tracks, split by subsystem so no two edit the same files. The merge owner merges; tracks never merge or deploy.

| phase | tracks (parallel) | lands | wall time |
|---|---|---|---|
| C0 · Pin | one track: E1 format and the director's TypeScript interface (conditions, actions, commands), stubbed, merged first | the contract every track builds against | 2 days |
| C1 · Engine | `mission-sim`: E3, E4, E5 · `mission-maps`: E2, E10 · `mission-ui`: E6, E7, E8, E9 · `campaign-words`: final story, all briefings and lines, portraits brief | a director that runs a test mission end to end; screens on stubs | 6 to 8 days |
| C2 · Act 1 | `mission-sim` and `mission-maps` build missions 1.1 to 1.5 together; `mission-ui` finishes the screens; art starts portraits | **Act 1 on dev for solar.io to play.** His notes change the mission format before 16 more missions use it | 3 days |
| C3 · Acts 2 to 4 | one track per act (Fray, Kiln, Null Directive), each owning its `content/campaign/<act>/` folder; a new condition or action goes through `mission-sim`'s owner | 15 missions | 7 to 9 days |
| C4 · Finale and finish | finale, voice, balance pass per difficulty (each mission played headless at Easy, Normal and Hard), Field Manual page | the whole campaign on dev | 3 days |

Gates per mission: the validator, its headless win and loss, `npm run test:full` on merge, and one human play by a tester in the browser (a QA dev server, real clicks) before it counts as done. The director's merge gets a verifier (risky tier) and a break-the-protection test: a forged `mission.*` command from the player must be refused, and a checkpoint missing the director's state must fail the persist test.

## 8. Risks

- **The director is a second AI in the sim.** It can slow ticks on big maps. Conditions are indexed by area and event, not scanned every tick; the tick bench (`2050-go-forward.md` A6, not the rework's A6) runs on mission 4.5 (the largest).
- **Generals not built yet.** Acts 2 to 4 use the Kiln, Fray and Null Directive generals. If one slips, its missions use Standard; the mission files name the general, so it is a one-line change later.
- **Balance moves under the missions.** C7 and the generals balance pass change numbers. Each mission's headless test is its guard: a change that makes a mission unwinnable or trivial fails it.
- **Words budget.** About 400 lines of dialogue. Written once by `campaign-words` against a style sheet, not per mission by five tracks.
- **Voice licensing.** Only local open-weight voices go in git (`docs/licensing.md`). Text-only missions ship first if voice slips.

## 9. What we do not build

- No unit or rank carry-over between missions, no branching story inside an act, no pre-rendered video, no mission editor UI for players (the JSON format and the CLI are the editor; the mod app can come later), no co-op campaign (multiplayer is E1, last).

## 10. Decisions for solar.io

The decision page asks these, with the recommendation marked.

1. **Story structure**: one shared story in four faction acts (Rec) · four separate faction campaigns · two paired campaigns (Argent with Kiln, Fray with Null Directive).
2. **Size**: 13 missions (3 per act plus finale) · 21 (Rec) · 29 (7 per act plus finale).
3. **Premise**: Brownout (Rec) · The Directive · Four Claims.
4. **Mission order**: fixed order · a board of three open missions in each act's middle (Rec) · branching story.
5. **Between missions**: nothing carries but progress (Rec) · unlocks and general cards carry · veteran units carry.
6. **Presentation**: still briefings and talking heads, text first and voice later (Rec) · the same plus in-engine cutscenes · text only.
7. **Mission scripting**: sim director with data triggers (Rec) · client-side driver · missions as code.
8. **Maps**: mission layers on the ten hero maps (Rec) · mostly new maps · a mix with two or three new set-piece maps.
9. **Generals in missions**: set per mission, then the player's pick in each act's last mission (Rec) · always the player's pick · Standard only.
10. **Finale**: pick Argent, Kiln or Fray (Rec) · the same plus a Null Directive finale · one fixed ending.
11. **Feats**: one or two optional medal goals per mission (Rec) · none.

## 11. Sources

From `docs/research/rts-campaigns-2026-12.md`:

Developer and designer primary:
- https://gameinformer.com/games/starcraft_ii_wings_of_liberty/b/pc/archive/2009/10/30/feature-lead-designer-dustin-browder-on-story-and-map-design-in-starcraft-ii
- https://www.gamedeveloper.com/design/crafting-the-multiple-victory-states-of-the-rts-i-northgard-i-
- https://www.gamedeveloper.com/business/the-design-of-i-starcraft-ii-i- (no campaign content)
- https://www.gamedeveloper.com/game-platforms/gdc-2011-strategy-game-veterans-look-at-the-genre-s-biggest-challenges
- https://kingart-games.com/article/43
- https://numantiangames.com/News/2018-09-27-they-are-billions-update-campaign-development-i/
- https://numantiangames.com/News/2019-04-02-they-are-billions-update-campaign-development-iii/
- https://www.gameshedge.com/interview-splitgate-ironworks/
- https://www.gamewatcher.com/tempest-rising-creative-director-frederik-schreiber-slipgate-ironworks-interview-highlights
- https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/035_Events/
- https://s2editor-guides.readthedocs.io/New_Tutorials/03_Trigger_Editor/034_Actions/
- https://modenc.renegadeprojects.com/Maps/Section:_Triggers

Press and community:
- https://www.pcgamesn.com/company-of-heroes-3/dynamic-mission-design
- https://www.pcgamer.com/games/strategy/relic-thought-company-of-heroes-3s-ambitious-dynamic-campaign-would-eventually-come-together-but-it-didnt-we-bit-off-more-than-we-could-chew/
- https://www.pcgamer.com/games/rts/classic-real-time-strategy-campaign-storytelling-golden-age-tempest-rising (sponsored)
- https://dawnofwar2.wiki.gg/wiki/Dawn_of_War_II/Campaign (community)

Wikipedia (mission counts and reception quotes; secondary):
- https://en.wikipedia.org/wiki/StarCraft_II:_Wings_of_Liberty
- https://en.wikipedia.org/wiki/StarCraft_II:_Heart_of_the_Swarm
- https://en.wikipedia.org/wiki/StarCraft_II:_Legacy_of_the_Void
- https://en.wikipedia.org/wiki/Command_%26_Conquer:_Red_Alert
- https://en.wikipedia.org/wiki/Command_%26_Conquer:_Tiberian_Sun
- https://en.wikipedia.org/wiki/Homeworld
- https://en.wikipedia.org/wiki/Dawn_of_War_II
- https://en.wikipedia.org/wiki/Warhammer_40,000:_Dawn_of_War:_Dark_Crusade
- https://en.wikipedia.org/wiki/Iron_Harvest
- https://en.wikipedia.org/wiki/Tempest_Rising
- https://en.wikipedia.org/wiki/Northgard
- https://en.wikipedia.org/wiki/Total_Annihilation
- https://en.wikipedia.org/wiki/Age_of_Empires_IV
- https://en.wikipedia.org/wiki/Age_of_Empires_II
- https://en.wikipedia.org/wiki/Warcraft_III:_Reign_of_Chaos
- https://en.wikipedia.org/wiki/They_Are_Billions
- https://en.wikipedia.org/wiki/Mindustry (no campaign detail beyond sector capture)

Search-only leads (not fetched): https://www.hiveworkshop.com/threads/unit-dies-in-region.219652 ; https://www.hiveworkshop.com/threads/units-enters-region.257239 ; https://vice.com/en_us/article/qv7my5/they-are-billions-gets-the-single-player-campaign-nobody-needed ; https://ares-docs.readthedocs.io/zh-cn/latest/new/triggerevents.html
