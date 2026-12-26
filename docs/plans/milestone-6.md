# Milestone 6 — Skirmish vs AI: implementation plan

Oct 19, 2026 · systems-architect-planner · for repo `main` at `16e5570` plus the M5 integration merge in flight

**Gate (architecture doc, scoped by D7):** USA vs China on a stock map, playable to a win against the AI, with a core roster (tanks, infantry, basic aircraft, no general powers). Proven by conformance scenarios (headless and in Chrome, same hashes), headless AI-vs-AI matches with outcome bounds, and an Agent Brave walkthrough of a full USA vs China game against a Medium AI on Tournament Desert that ends on the end-of-game screen.

**How claims are marked.** **[verified]** = checked in EA's GPL source under `.ref/CnC_Generals_Zero_Hour/GeneralsMD/Code/GameEngine` (file and line given), in solar.io's install (`GEN_ZH_DATA`, read only), in the WP-C rules pack at `/private/tmp/gen-packs-m5c` (`gen.rules/2`), in the behaviour inventory on branch `claude/agent-a0548a3087c291ffe` (WP-C regenerated it with module statuses), or by running code in this session. **[unverified]** = an estimate or assumption the coder must confirm before relying on it. Sizes are M2 agent-days (S 0.5, M 1, L 2, XL 5); they are relative weights for balancing (M4's 61 planned days took about 80 minutes of wall clock), not durations.

**Work in flight, not planned over.** The M5 integration coder is merging WP-C and wiring the Chinook land hook, the supply-centre spawn, passenger firing and the enter/evacuate/exit commands, then proving the zh `m5-*` scenarios and a browser economy loop. This plan assumes it lands first; phase 0 step 0 checks it and absorbs what it leaves.

---

## 1. Summary

Milestone 6 turns the M5 sandbox into a real skirmish: an AI opponent that builds a base, harvests, trains teams and attacks in waves; win and lose conditions; shroud and fog; a minimap; full skirmish setup; the module types the core roster still lacks (jets with airfields, helicopter and jet crashes, countermeasures, fire, crushing, hordes, propaganda); and the client polish a full game needs.

**The finding that shapes the AI.** D1 says "a native AI driven by the `AIData` build lists". The build lists hold *where* each structure goes, not *when*: in stock `AIData.ini` every entry except the command centre is `AutomaticallyBuild No` [verified, `zh.GameData` AIData block], and EA's `AISkirmishPlayer::processBaseBuilding` only builds entries that are automatic or have been marked priority (`AISkirmishPlayer.cpp:204–222`) [verified]. The marks, the team production conditions, the attack-wave timing and every team's orders come from `Data/Scripts/SkirmishScripts.scb`: 639 scripts and 219 team templates for USA and China, using 27 condition kinds and 46 action kinds [verified, parsed this session]. So the native AI is a TypeScript port of EA's player AI (`AIPlayer.cpp` 3,855 LOC, `AISkirmishPlayer.cpp` 1,238 LOC) driven by data the importer compiles from the build lists, `AIData` and the skirmish scripts into a closed engine vocabulary. It is not EA's general script engine (no map scripting, about 330 kinds, D1's 45–60-day option); it interprets only the kinds those 639 scripts use, and any it does not support are counted by the importer and inert in the sim, which is what EA itself does with an unknown kind (`Scripts.cpp:1694–1720, 2456–2490`). This keeps EA's build-order shapes and wave timing as data, and keeps Zero Hour names out of engine code (principle 2). Decision M6-S1 records it.

**Work split:** phase 0 (contracts, `gen.rules/3` and `gen.map/1` and `gen.scenario/2` types, the controller step, the roster filter, `fixture:skirmish`), then four coders on disjoint files:
- **A** the skirmish AI player (sim);
- **B** air and weapons (jets, airfields, wings, crashes, countermeasures, continuous fire, weapon commands) plus the sim tick budget;
- **C** importer v3 first (all M6 mappers, the skirmish AI data, map areas, audio and HUD images), then ground module types (fire, crush, horde, propaganda, healing containers, fences);
- **D** vision (shroud, fog, stealth hook), victory, and the client (shroud renderer, minimap, setup, start and end screens, polish, audio playback, instancing).

Then an integration pass that runs the real-data gate in Node and Chrome. Size ≈ 103 agent-days (P0 3, A ≈ 28, B ≈ 23, C ≈ 22, D ≈ 24, integration 3).

---

## 2. Context and requirements

### 2.1 User journeys

1. **Play to a win.** solar.io opens `https://<host>:7111/?dev-data=1`, the start screen, then Skirmish: Tournament Desert, USA, colour blue, $10,000, one opponent "China — Medium AI", red. The China AI builds a power plant, then a supply centre and barracks, a war factory, Gattling cannons on its front, an airfield; its trucks harvest; about three minutes in, its first wave (Red Guards, then Gattling tanks and Battlemasters) comes up the centre path. solar.io defends, builds an airfield, flies Raptors that take off from the runway, fire their missiles, return and reload; destroys every China structure that counts for victory and sees "Victory" with the game time and stats.
2. **Lose properly.** Same as China against a Hard USA AI; when his last counting structure falls he sees "Defeat", the map reveals, his remaining units die (EA `Player::killPlayer`).
3. **Fog of war.** Only what his units and buildings see is shown; explored ground he no longer watches is fogged and shows enemy structures as last seen; unexplored ground is black; the minimap matches.
4. **Watch the AI think.** A debug panel shows each AI's escalation counter, wave, flags, team queue and the next build; `npm run scenario -- packages/sim/scenarios/zh/m6-ai-*` replays AI-vs-AI matches with the same hashes as Chrome.

### 2.2 Non-functional requirements

| Area | Requirement |
|---|---|
| Determinism | As M4 and M5: same content, seed and command log give the same per-tick hash in Node and Chrome. The AI runs inside the sim, draws only from the logic RNG and acts only through commands, so an AI game replays from its command log with the AI switched off and gives the same world hashes. |
| Purity | `@threat-command/sim/src` stays pure; the behavioural purity test runs the new scenarios. |
| Performance | One tick: mean ≤ 4 ms, p95 ≤ 12 ms with two AI armies on Tournament Desert (≈ 350 objects including structures and projectiles) on crichton, measured with `--profile` [targets unverified]. Today `synthetic/stress-200` measures mean 6.7 ms, p95 31.9 ms, max 53.5 ms for 200 fighting vehicles [verified, run this session], so this is real work. Client: ≥ 60 fps at 1080p and ≥ 30 fps at 4K with the same armies [targets unverified]. |
| Fidelity | Exact where data fixes it (escalation and wave periods, build-list layout, gatherer counts, shroud persistence, parking slots, heal rates, horde counts, burn damage); tolerances only where movement or the RNG decides timing, with bounds derived from the data (section 8). |
| Fairness | The client never receives an object the local player cannot see (shrouded enemies are left out of the snapshot; fogged structures arrive as ghosts). |
| Longevity | One spec page with vectors per new component, `gen.rules/3`, `gen.map/1`, `gen.scenario/2` documented with converters, no new runtime dependencies. |
| Observability | Every AI decision that matters emits an `ai*` event (script fired, structure chosen, team queued, team activated, wave launched); unsupported script kinds are counted at import and reported once at runtime; the scenario runner prints AI state on failure. |

### 2.3 Constraints and assumptions

- Principle 2 holds. EA hard-codes names this milestone touches: `SCIENCE_*` and team names in scripts, `[Skirmish]MyInnerPerimeter` style area tokens, `"Center"`/`"Flank"`/`"Backdoor"` path labels (`AISkirmishPlayer.cpp:615–620`), `SCVeter1..3` images (`Drawable.cpp:279–281`) [verified]. The importer turns each into data or an engine token; the sim never sees them.
- No EA data committed. `SkirmishScripts.scb` (2,272,629 bytes) is a loose file in the install's `Data/Scripts/`, not inside a `.big` [verified]; the importer reads it from the data directory like the archives. Scenarios carry ids and numbers derived from the data, hand-typed.
- M5 has merged (`gen.rules/2` real, `m5-*` green, browser economy loop shown). Phase 0 step 0 verifies.
- Dev only, as before: crichton launchd services, no prod, no auth, no secrets, no LLM (M4 D12). Ports 7100/7101 and 7110/7111 stay live; agent QA uses 7120–7139.
- Map scripting stays a non-goal: the AI uses the standard `SkirmishScripts.scb` even on maps that carry their own scripts (58 of 116 maps in `MapsZH.big` have more than 200 bytes of scripts [verified]; EA uses map scripts when a skirmish side has them, `SidesList.cpp:507–518`, and whether any official skirmish map does is [unverified]).

---

## 3. Verified facts the design rests on

### 3.1 What drives EA's skirmish AI [verified]

| Fact | Source |
|---|---|
| `AIData` globals: `StructureSeconds 0`, `TeamSeconds 10`, `Wealthy 7000`, `Poor 2000`, structure and team rates 2.0 / 0.6, `TeamResourcesToStart 0.1`, `MaxRecruitRadius 500`, `SkirmishBaseDefenseExtraDistance 150`, `RotateSkirmishBases No`, `SupplyCenterSafeRadius 300`, `RebuildDelayTimeSeconds 30`, `AIDozerBoredRadiusModifier 2`, `AICrushesInfantry Yes` | stock `AIData.ini` via `zh.GameData` unmapped |
| `SideInfo America` / `China`: `ResourceGatherersEasy/Normal/Hard 2/2/2`, `BaseDefenseStructure1 AmericaPatriotBattery` / `ChinaGattlingCannon`, two `SkillSet`s of sciences | same |
| `SkirmishBuildList America`: 18 entries (command centre, 6 power plants, airfield, barracks, particle cannon, strategy centre, 4 supply drop zones, 2 war factories, Patriot) with `Location`, `Angle`, `Rebuilds`, `InitiallyBuilt No`; only the command centre is `AutomaticallyBuild Yes`. China: 18 entries likewise (command centre `Rebuilds -1`, one war factory `Rebuilds -1`) | same |
| Build-list adjust: the starting command centre is destroyed and rebuilt from the list; every entry is translated so the list's command centre sits on the real one and rotated by `3π/4` (plus a 3×3-grid angle only when `RotateSkirmishBases`) | `AISkirmishPlayer.cpp:965–1066, 1075–1110` |
| Base building: every 2 s while ready; scans the list for destroyed entries (rebuild after `RebuildDelayTimeSeconds`), resumes construction with a dozer, takes the first priority entry, forces a power plant when under-powered, builds one structure per pass, then waits `StructureSeconds` (÷ rate when poor or wealthy) | `AISkirmishPlayer.cpp:99–314, 871–898` |
| `buildStructureWithDozer`: money check, legality, then a spiral search up to 120 cells for skirmish AIs; if the dozer cannot path there it is **teleported** | `AIPlayer.cpp:515–700` |
| Base defences: placed on a circle of radius base radius + 150 toward the `Center<n>` path (front) or alternately `Flank<n>` / `Backdoor<n>` (flank), fanned left and right by `4 × structure radius` of arc, up to ±π/3 | `AISkirmishPlayer.cpp:566–711` |
| Teams: a team is a good idea when its production condition holds, it is under `MaxInstances`, not already queued, every unit has a factory, one factory is idle and money ≥ `TeamResourcesToStart × Σ cost × (min+max)/2`; the highest-priority candidates are drawn by the logic RNG; reinforcement of `AutoReinforce` teams first; then `TeamSeconds` (÷ rate) before the next | `AIPlayer.cpp:1451–1740` |
| Team queue: work orders train or recruit (within `MaxRecruitRadius`); a queued team that times out is kept if its minimum is built, else disbanded; a ready team is activated when idle or after 60 s; activation runs its on-create script; generic script hooks are evaluated every frame per team | `AIPlayer.cpp:2654–2900`, `Team.cpp:2530–2556` |
| Supply: a supply centre's desired gatherers = `ResourceGatherers<difficulty>` + 1 ("a freebie") | `AIPlayer.cpp:190–220` |
| Enemy: re-acquired every 5 s, the closest enemy base (structure bounds centre), crippled enemies and ones other AIs already target are penalised | `AISkirmishPlayer.cpp:485–561` |
| Difficulty: scripts carry Easy/Normal/Hard flags and run only at their player's difficulty; gatherer counts; attack-victim choice (Easy random, Normal closest, Hard all on the first) | `ScriptEngine.cpp:6957–6966`, `AIPlayer.cpp:203–212`, `AIStates.cpp:5960–6020` |
| No health or damage handicap in skirmish: `HumanSoloPlayerHealthBonus_*` applies only in single-player games | `Player.cpp:3370–3376`, `GameLogic.cpp:299` |
| A script with `DelayEvaluation d > 0` is first evaluated at a random frame in [0, 60] (logic RNG), then every `30·d` frames | `ScriptEngine.cpp:6892–6900, 6969–6976` |
| Logic order: script engine, then the command list, then object updates, then `TheAI` (pathfind queue, then each player's AI), then partition, then victory | `GameLogic.cpp:3624–3793` (window read this session) |

### 3.2 The skirmish scripts (parsed this session with a scratch reader over `ChunkCursor`) [verified]

- Chunks: `PlayerScriptsList`, `ScriptsPlayers`, `ObjectsList`, `PolygonTriggers`, `ScriptTeams`, `WaypointsList`. Formats: `Scripts.cpp:525–2700` (script: name, three comments, active, one-shot, easy, normal, hard, subroutine bytes, `delay` int from v2; `OrCondition` → `Condition` {type, name key (v ≥ 4), params}; `ScriptAction` / `ScriptActionFalse` {type, name key (v ≥ 2), params}; parameter {type, then three reals for `COORD3D`, else int, real, string}); teams are plain dicts (`SidesList.cpp:459–476`).
- `ScriptTeams`: 1,340 dicts; 103 owned by `SkirmishAmerica`, 116 by `SkirmishChina`. Keys: `teamName`, `teamOwner`, `teamUnitType1..7`, `teamUnitMinCount1..7`, `teamUnitMaxCount1..7`, `teamProductionPriority`, `…SuccessIncrease`, `…FailureDecrease`, `teamMaxInstances`, `teamProductionCondition`, `teamOnCreateScript`, `teamGenericScriptHook0..3`, `teamInitialIdleFrames`, `teamAggressiveness`, `teamAutoReinforce`, `teamIsAIRecruitable`, `teamExecutesActionsOnCreate`, and others.
- Script lists 1 (USA) and 2 (China): 639 scripts in groups such as "Escalation", "Build Conditions – Easy/Normal/Hard", "Base Building – Easy/Normal/Hard", "Attack Waves", "Generic Attack", "Upgrades", "Paper Work" (object lists and attack priorities), "Garrison", "Tech Buildings", "Generals Powers".
- Condition kinds (27): `FLAG` 228, `COUNTER` 183, `PLAYER_HAS_OBJECT_COMPARISON` 135, `NAMED_NOT_DESTROYED` 96, `CONDITION_TRUE` 91, `BUILT_BY_PLAYER` 90, `PLAYER_HAS_CREDITS` 76, `START_POSITION_IS` 48, `TIMER_EXPIRED` 47, `SKIRMISH_SPECIAL_POWER_READY` 46, `TEAM_HAS_UNITS` 22, `PLAYER_POWER_COMPARE_PERCENT` 18, `SKIRMISH_VALUE_IN_AREA` 10, `PLAYER_HAS_COMPARISON_UNIT_TYPE_IN_TRIGGER_AREA` 10, `PLAYER_HAS_POWER` 9, `TEAM_INSIDE_AREA_PARTIALLY` 7, `PLAYER_HAS_NO_POWER` 7, `SUPPLY_SOURCE_SAFE` 4, `SKIRMISH_PLAYER_FACTION` 4, `PLAYER_BUILT_UPGRADE` 3, `TEAM_DESTROYED` 2, `SKIRMISH_UNOWNED_FACTION_UNIT_EXISTS` 2, `SKIRMISH_TECH_BUILDING_WITHIN_DISTANCE` 2, `PLAYER_ALL_DESTROYED` 2, `UNIT_HEALTH` 1, `TEAM_OUTSIDE_AREA_ENTIRELY` 1, `PLAYER_ACQUIRED_SCIENCE` 1.
- Action kinds (46), largest first: `OBJECTLIST_ADDOBJECTTYPE` 746, `SET_ATTACK_PRIORITY_THING` 165, `ENABLE_SCRIPT` 129, `TEAM_GUARD_AREA` 111, `SET_FLAG` 107, `SKIRMISH_BUILD_BUILDING` 68, `DISABLE_SCRIPT` 58, `TEAM_ENTER_NAMED` 48, `TEAM_APPLY_ATTACK_PRIORITY_SET` 35, `SET_COUNTER` 34, `SET_TIMER` 30, `TEAM_USE_COMMANDBUTTON_ABILITY` 29, `AI_PLAYER_BUILD_SUPPLY_CENTER` 27, `CALL_SUBROUTINE` 26, `AI_PLAYER_BUILD_UPGRADE` 26, `PLAYER_GIVE_MONEY` 24, `SET_MILLISECOND_TIMER` 21, `NO_OP` 21, `TEAM_HUNT` 20, `SKIRMISH_FIRE_SPECIAL_POWER_AT_MOST_COST` 20, `INCREMENT_COUNTER` 17, `SKIRMISH_BUILD_STRUCTURE_FLANK` 15, `TEAM_EXECUTE_SEQUENTIAL_SCRIPT` 14, `SKIRMISH_BUILD_STRUCTURE_FRONT` 10, `BUILD_TEAM` 10, `SKIRMISH_MOVE_TO_APPROACH_PATH` 8, `SKIRMISH_FOLLOW_APPROACH_PATH` 8, `SKIRMISH_BUILD_BASE_DEFENSE_FRONT` 7, `TEAM_STOP_AND_DISBAND` 6, `TEAM_PARTIAL_USE_COMMANDBUTTON` 6, `TEAM_MOVE_TOWARDS_NEAREST_OBJECT_TYPE` 6, `TEAM_LOAD_TRANSPORTS` 6, `TEAM_HUNT_WITH_COMMAND_BUTTON` 6, `SKIRMISH_BUILD_BASE_DEFENSE_FLANK` 5, `TEAM_MERGE_INTO_TEAM` 4, `TEAM_GARRISON_NEAREST_BUILDING` 3, `TEAM_DECREASE_PRIORITY` 3, `TEAM_STOP` 2, `TEAM_EXIT_ALL` 2, `TEAM_CAPTURE_NEAREST_UNOWNED_FACTION_UNIT` 2, `TEAM_AVAILABLE_FOR_RECRUITMENT` 2, `TEAM_ATTACK_AREA` 2, `PLAYER_SELL_EVERYTHING` 2, `PLAYER_ENABLE_UNIT_CONSTRUCTION` 2, `PLAYER_ENABLE_BASE_CONSTRUCTION` 2, `TEAM_SET_ATTITUDE` 1.
- Comparison operands: 0 `<`, 1 `≤`, 2 `=`, 3 `≥`, 4 `>`, 5 `≠` (`Scripts.h:783–788`).
- Timing data (both factions identical): `_ESCALATION` +1 every 20 s (Easy) or 10 s (Normal, Hard). Attack waves set `_ATTACK_WAVE` at escalation ≥ 15 / 50 / 100 (Easy), 15 / 50 / 75 / 100 (Normal), 1 / 15 / 25 / 40 / 60 (Hard), each "Set" script delay 5 s; each "Execute" script (not one-shot) sets `_LAUNCH_ATTACK` every 210 s (Easy), 90 / 90 / 60 / 60 s (Normal), 30 s (Hard; USA waves 4 and 5 use 45 and 40 s).
- Normal base order (USA; China the same shape): power plant (always) → supply centre (`AI_PLAYER_BUILD_SUPPLY_CENTER`, min cash 10,000) and barracks, both after a power plant is built → war factory after the supply centre → first defence front and fire base at escalation ≥ 10 with credits ≥ 1,200 → airfield at escalation ≥ 10 and credits ≥ 2,500 → strategy centre at escalation ≥ 30 → more power plants by power percent and counts.
- Wave teams for Normal use, for USA: Rangers, Humvees, Missile Defenders, Crusaders, Paladins, Comanches, Tomahawks, Sentry Drones, Avengers, Microwaves; for China: Red Guards, Gattling tanks, Battlemasters, ECM tanks, MiGs, Inferno cannons, Overlords, Troop Crawlers. Teams' on-create scripts guard the inner or outer perimeter; generic hooks start the attack sequence (move to the `Center`/`Flank`/`Backdoor` approach path, follow it, hunt) when `_LAUNCH_ATTACK` is set.
- Money: every faction's list gives the AI `+2,200` at start ("… Give AI money to cover bug", all difficulties); Hard adds 15,000 and 20,000 at escalation 40 and 75; base expansion adds 4,000 [verified for USA; the coder confirms China].

### 3.3 Maps [verified]

- Stock maps carry polygon triggers `InnerPerimeter<n>` / `OuterPerimeter<n>` per start (64 maps), `CombatZone` (65 of 116), and waypoint paths labelled `Center<n>`, `Flank<n>`, `BackDoor<n>` (Tournament Desert has all six). The M3 maps pack keeps waypoints and labels but not polygon triggers, so `gen.map/1` adds them.
- Placements on the 64 official skirmish maps: 57,063 resolvable objects; 3,400 structures (151 small; 1,777 garrisonable; 406 tech-flagged); 2,083 fence objects on 31 maps. EA's pathfinder blocks cells only for non-small, non-mobile ground structures and for fences (`AIPathfind.cpp:4117–4195`), not for trees. M5-D6 spawns structures but not fences.

### 3.4 Victory [verified]

- Skirmish sets `VICTORY_NOBUILDINGS` (`GameLogic.cpp:1630`): a player is defeated when it has no live object that is both `STRUCTURE` and `MP_COUNT_FOR_VICTORY` (`VictoryConditions.cpp:276–306`, `Team.cpp:1711–1726`); the game ends when only one alliance is left. A defeated player's containers are emptied and its teams killed (`Player.cpp:2055–2077`); the map is revealed to it.
- Counting structures in the roster: command centre, power plant, barracks, supply centre, war factory, airfield, strategy centre (USA); command centre, power plant, barracks, supply centre, war factory, airfield, propaganda centre, speaker tower (China). Patriot and Gattling cannon do not count [stock ruleset].

### 3.5 Shroud and fog [verified]

- Per partition cell (`PartitionCellSize 40`) and player: a looker count; status clear (lookers > 0), fogged (seen before, nobody looking), shrouded (never seen) (`PartitionManager.cpp:1272–1392`).
- An object looks with `ShroudClearingRange` for itself and its allies (radius = bounding circle while under construction), plus `ShroudRevealToAllRange` for everyone unless stealthed and undetected; contained objects in non-garrison containers do not look; a look is undone `UnlookPersistDuration` later — stock 5,000 ms = 150 ticks (`Object.cpp:4933–5060, 5152–5175`, `PartitionManager.cpp:4058–4070`, GameData).
- Display: `FogAlpha 127`, `ShroudAlpha 0`, `ShroudColor 255,255,255` (GameData).

### 3.6 Air [verified]

- Both airfields: 2 runways × 2 parking places with bones `Runway<c>Park<r>Han`, `Runway<c>Parking<r>`, `Runway<c>Prep<r>`, `RunwayStart<c>`, `RunwayEnd<c>`, plus `HeliPark01` (USA `abarfrccmd.glb`, China `nbairfield.glb` in the skin) and `NumRows 2`, `NumCols 2`, `HasRunways Yes`, `HealAmountPerSecond 10`, `ApproachHeight 50` (`ParkingPlaceBehavior.cpp:100–140, 782–893`). The airfields have no production-exit module, so the parking place is the exit.
- Raptor and MiG: `ai.jet` with `needsRunway true`, `takeoffPauseMs 500`, `keepsParkingSpaceWhenAirborne true`; locomotor sets `normal` (`wings`, speed 175 / 160) and `taxiing` (`zh.BasicJetTaxiLocomotor`). The M4 locomotor does not run `wings` (`move/locomotor.ts:6`) and `ai/heli.ts` defers parking and return-to-base.
- Countermeasures on Comanche and Raptor: triggered by `Upgrade_AmericaCountermeasures`, volley 2, 3 volleys 1,000 ms apart, reload 4,000 ms, `EvasionRate 30%`, decoy delay 200 ms.

### 3.7 Other module data [verified]

- `HordeUpdate` (Red Guard): radius 30, count 5, infantry, allies only, update 1,000 ms, rub-off radius 60.
- `FlammableUpdate` (most vehicles and structures): aflame 5,000 ms, 3 damage per 500 ms (Patriot 5).
- `StealthUpdate` on every core-roster unit that has one is `InnateStealth No`; no core-roster object is innately stealthed. Pathfinder, Black Lotus, Stealth Fighter and Sentry Drone are (all outside the core roster).
- `FireWeaponWhenDeadBehavior` on the Battlemaster needs `Upgrade_ChinaNuclearTanks` (outside the roster); the China power plant's fires unconditionally [unverified: read its block].
- Sampled audio in `AudioEnglishZH.big` is PCM WAV (format tag 1, mono) and so decodable by Web Audio as is; music tracks in `MusicZH.big` are MP3. Speech and EVA formats are [unverified].

---

## 4. The core roster (gate scope)

Objects outside this list are not buildable in the gate for either side (the roster filter, 5.6); the AI's team templates lose those unit lines, and a team left with no buildable unit is never chosen (EA skips templates with no factory, `AIPlayer.cpp:1451–1470`).

| Side | Structures | Units | Upgrades |
|---|---|---|---|
| USA | Command Center, Power Plant, Barracks, Supply Center, War Factory, Airfield, Strategy Center (battle plans and spy vision inert), Patriot Battery | Dozer, Chinook, Ranger, Missile Defender, Humvee, Crusader, Tomahawk, Comanche, Raptor | Advanced Control Rods, Composite Armor, Supply Lines, Advanced Training, Chemical Suits, Flash-Bang, TOW, Comanche Rocket Pods, Laser Missiles, Countermeasures, Bunker Busters |
| China | Command Center, Power Plant, Barracks, Supply Center, War Factory, Airfield, Propaganda Center, Gattling Cannon, Speaker Tower | Dozer, Supply Truck, Red Guard, Tank Hunter, Battlemaster, Gattling Tank, Overlord, MiG, Helix | Radar, Chain Guns, Black Napalm, Aircraft Armor, Nationalism, Subliminal Messaging, Overlord Gattling, Overlord Battle Bunker, Overlord Propaganda Tower, Helix Gattling, Helix Battle Bunker, Helix Propaganda Tower |

Left out, each for a stated reason: anything behind a general's science (Paladin, Pathfinder, Stealth Fighter, Nuke Cannon: D7 says no general powers), garrison containers (Fire Base, Bunker), superweapons, drones (`slaved`), stealth units, hackers and Black Lotus, mines, the Supply Drop Zone (cargo plane), Burton, Microwave, Avenger, Medic, Biohazard Tech, Sentry Drone, ECM, Inferno, Dragon, Troop Crawler, Listening Outpost, Internet Center, Nuclear Missile Launcher, capture-building and the special abilities. The list is a committed data file (`content/rosters/zh-core-m6.json`, ids only, no values) so the engine stays free of Zero Hour names and M6b deletes the filter rather than code.

### 4.1 Module types the core roster still needs (statuses from the WP-C inventory)

| Engine type | Status | Size | Roster users | Owner |
|---|---|---|---|---|
| `ai.jet` (full: runway takeoff and landing, taxi, return to base for ammo or when idle, out-of-ammo damage, parking hold) | partial (heli mode) | XL 5 | Raptor, MiG; Comanche's return to its pad | B |
| `parkingPlace` (slots from bones, reservations, aircraft production exit, runway queue, heal, heli pad, "no free slot" rejection) | unported | XL 5 | both airfields | B |
| `wings` locomotor and 3-D orientation (bank, pitch) | unported | L 2 [est] | Raptor, MiG | B |
| `slowDeath.jet` (fall, spin, crash OCLs) | partial | M 1 | Raptor, MiG | B |
| `slowDeath.helicopter` (spiral, blade, crash) | partial | L 2 | Comanche, Helix, Chinook | B |
| `countermeasures` + missile decoy hook in `ai.missile` | unported / partial | L 2 + S | Comanche, Raptor | B |
| `assistedTargeting` | unported | M 1 | Patriot | B |
| Continuous fire in the weapon set (Gattling spin-up) | partial (weapon set) | M 1 [est] | Gattling tank and cannon, Overlord Gattling, Helix | B |
| `fireWeapon` and `switchWeapon` command buttons | none | M 1 [est] | Comanche rocket pods, Ranger flash-bang | B |
| `hunt` and `guardArea` AI states | none | M 1.5 [est] | every AI team | A |
| `flammable` (aflame, burned death) | unported | M 1 | 31 roster objects | C |
| `fireWeapon.periodic` and fire fields from napalm OCLs [whether MiG napalm creates fire objects is unverified] | unported | M 1 | MiG, Black Napalm | C |
| `death.fireWeapon` | unported | M 1 | China power plant, Overlord, Battlemaster | C |
| `squish` and crush levels on the collide pass | unported | M 1 + S | infantry vs tanks | C |
| `horde` (and the Nationalism upgrade's bonus) | unported | L 2 | Red Guard, Tank Hunter, Battlemaster | C |
| `propagandaTower` | unported | L 2 | Speaker Tower, Overlord and Helix upgrades | C |
| `container.heal` | unported | M 1 | both barracks | C |
| `autoFindHealing` | unported | M 1 | Ranger, Missile Defender | C |
| `onCreate.veterancy`, `onCreate.lockWeapon` | unported | S + S | Red Guard, Battlemaster, Ranger | C |
| Fences as obstacles (map placements) | none | M 1 [est] | 31 maps | C |
| `stealth` inert for non-innate configs; stealth status in visibility and targeting | unported | S [est] | 13 roster objects carry it | D |

Inert in the gate, reported once when spawned, and listed in section 15: `power.*`, `specialAbility`, `spectreGunshipDeployment`, `onCreate.preorder`, `upgrade.grantScience` effects, `battlePlan`, `spyVision`, `generateMinefield`, `death.ejectPilot`, `poisoned`, `commandButtonHunt`, `stealthDetector`, `container.garrison`.

---

## 5. Architecture overview

### 5.1 Data flow

```
install (.big + Data/Scripts/SkirmishScripts.scb, read only)
  │ @threat-command/formats  scripts/ (scb chunk reader: script lists, teams, players)  — browser-safe
  │ @threat-command/importer rules phase  → zh-rules gen.rules/3  (+ kind skirmishAi per faction, gameData.ai globals,
  │                                                       M6 component configs, parking and runway geometry from bones)
  │               maps phase   → zh-maps gen.map/1   (+ areas: polygon triggers)
  │               skin phase   → zh-skin (+ audio/events.json, audio/*.wav, ui veterancy images, player colours)
  ▼
SimContent v3 ─► World ◄── commands (human: client; ai: controllers, logged with source 'ai')
                   step(): 0 controllers (AI rule engine + player AI) → 1 commands (AI first, then human)
                           → 2 updates → 3 pathfinder → 4 partition + collide + vision → 5 destroy → 5b sell
                           → 6 delayed damage → 7 victory → events, hash (world) and controller hash
                   ├─► snapshot v3 for one viewing player (visible objects, fog ghosts, shroud grid, player block)
                   ├─► events (combat, economy, ai*, playerDefeated, gameOver)
                   └─► ui queries (buttons, minimap, aiDebug)            ──► sim worker ──► main thread (@threat-command/client, apps/game)
```

The AI is a **controller** inside the sim (M4 §16.3: "AI player as a command producer inside the sim"). Each tick, step 0 runs every controller in player order; a controller reads the world and calls `world.issue(command)` with `source: 'ai'`. Those commands are applied first in step 1 of the same tick, before human commands, which matches EA's order (script engine before the command list) [deviation: EA's base and team building run after object updates; ours run before them, a fraction of a tick earlier]. Everything an AI does reaches the world through a command, including EA's cheats (`ai.giveMoney` for `PLAYER_GIVE_MONEY`, `ai.teleport` for the stuck dozer), so:

- **Live replay**: seed + human commands + controller configs → identical world and controller hashes (determinism).
- **Command replay**: the full command log with controllers off → identical world hashes. This is the purity test for the AI: any direct world mutation by a controller breaks it.

### 5.2 File layout and owners (P0 creates every new file as a stub; owners fill them)

```
content/rosters/zh-core-m6.json          P0                ids of the core roster (objects, upgrades), section 4
packages/formats/src/scripts/**          C                 scb reader (ScriptsPlayers, PlayerScriptsList, ScriptTeams), parameter types
packages/packs/src/
  rules.ts, simComponentsV3.ts           P0 (types) → C    gen.rules/3: skirmishAi kind, gameData.ai, M6 component configs, parking geometry
  maps.ts (gen.map/1 areas)              P0 → C
  audio.ts, validateAudio.ts             C                 skin audio events schema
  simScenario.ts (gen.scenario/2)        P0
  validateRules.ts                       C
packages/importer/src/
  rules/map/skirmishAi/**                C                 AIData globals, side info, build lists, teams, script compiler, ledger
  rules/map/components/** (M6 types)     C
  rules/map/parkingGeometry.ts           C                 bones → parking slots, runways, heli pad
  rules/migrateV3.ts                     C
  maps/** (areas)                        C
  skin/audio/**, skin/ui/** additions    C                 audio events and WAV copy; SCVeter1..3 and player colours
packages/importer/tests/realdata/{ai,m6}.real.test.ts, oracle/aiOracle.ts   C
packages/sim/src/
  contracts.ts, core/*, parts/index.ts, scenario/*, snapshot/*, content/*   P0, orchestrator-owned afterwards
  commands/availability.ts (roster rule only)                              P0
  aiplayer/**              A    controller, ruleEngine, conditions/*, actions/*, base/*, economy.ts, teams/*, behaviours/*, enemy.ts, debug.ts
  ai/states/{hunt,guardArea}.ts   A
  ai/jet/**, ai/heli.ts    B
  airfield/**              B    parkingPlace
  move/{wings.ts,locomotor.ts,physics.ts}  B
  combat/death/slowDeath.ts, combat/countermeasures.ts, combat/projectiles/missile.ts,
  combat/weaponSet.ts (continuous fire), combat/assistedTargeting.ts       B
  commands/weapon.ts       B    fireWeapon, switchWeapon handlers
  path/**, spatial/partition.ts (performance only, no semantic change)     B
  fire/**                  C    flammable, fire fields, fireWeapon.periodic, death.fireWeapon
  crush/**                 C    squish
  horde/**, propaganda/**  C
  contain/heal.ts, ai/autoFindHealing.ts, onCreate/{veterancy,lockWeapon}.ts  C
  setup/mapObjects.ts (fences)   C
  vision/**                D    shroud grid, look/unlook queue, object status, stealth hook, reveal on defeat
  victory/**               D
  ui/query.ts (minimap, aiDebug additions)   D
  tests/{aiplayer,ai}                         A
  tests/{jet,airfield,move,combat,commands,path}  B
  tests/{fire,crush,horde,propaganda,contain,onCreate,setup}  C
  tests/{vision,victory,ui}                   D
  tests/fixtures/skirmish.ts P0; each WP adds templates in tests/fixtures/skirmish{A,B,C,D}.ts
  scenarios/synthetic/m6-{a,b,c,d}-*.json, scenarios/zh/m6-{a,b,c,d}-*.json, scenarios/zh/m6-ai-*.json   owner by prefix (ai: A)
packages/client/**, apps/game/**     D
docs/components/*.md   owner of each component; docs/formats/{ruleset.md v3: C, maps.md v1: C, scenario.md v2: P0, audio.md: C, ui.md: D}
```

No file has two owners. `contracts.ts`, `core/*`, `parts/index.ts`, `scenario/*`, `snapshot/*` and `content/*` change after phase 0 only through the orchestrator, with a merge note. **A2 overflow:** `aiplayer/behaviours/**` and `aiplayer/actions/team*.ts` are designed to be handed to whichever coder finishes first (likely C) if A is the long pole at its merge-early checkpoint (section 12).

---

## 6. Phase-0 contracts (what every package codes against)

### 6.1 Controllers and command source

```ts
// contracts.ts additions (P0). Engine names only.
interface Controller {                       // one per computer player
  readonly player: PlayerIndex;
  update(ctx: ControllerCtx): void;          // step 0; may call ctx.issue(); must not mutate the world
  writeHash(h: HashWriter): void;            // controller state is hashed separately from the world
}
interface ControllerCtx {
  readonly world: ReadonlyWorldView;         // read-only facade: objects, players, content, map, queries, rng (logic stream)
  issue(command: Command): void;             // stamped for this tick, applied first in step 1, logged with source 'ai'
  emit(event: AiEvent): void;
}
interface World {                            // additions
  addController(c: Controller): void;        // scenario runner, skirmish setup
  controllersHash(): number;
  readonly vision: VisionService;            // D
  readonly victory: VictoryService;          // D
}
type CommandSource = 'player' | 'ai';
// LoggedCommand gains `source`; scenario replay option `controllers: 'live' | 'off'`.
```

`ReadonlyWorldView` is a TypeScript-level read-only view plus a runtime guard in tests (a proxy that throws on writes) used by the purity test.

### 6.2 New commands, rejections, events

```ts
type Command = /* M4, M5 */
  | { type: 'hunt'; player; objects: ObjectId[] }                                  // EA aiHunt
  | { type: 'guardArea'; player; objects: ObjectId[]; area: string }               // map area (polygon) by name or token
  | { type: 'attackArea'; player; objects: ObjectId[]; area: string }
  | { type: 'followPath'; player; objects: ObjectId[]; path: string; asGroup: boolean } // waypoint path by label
  | { type: 'fireWeapon'; player; objects: ObjectId[]; slot: WeaponSlot; target?: ObjectId; pos?: Vec2 }  // B
  | { type: 'switchWeapon'; player; objects: ObjectId[]; slot: WeaponSlot }         // B
  | { type: 'setAttackPriority'; player; objects: ObjectId[]; set: string | null }  // A's data, combat reads it
  | { type: 'ai.giveMoney'; player; amount: number }                                 // only from controllers
  | { type: 'ai.teleport'; player; objects: [ObjectId]; to: Vec2 }                  // only from controllers
  | { type: 'debug.reveal'; player; to: PlayerIndex };                               // QA
type CommandRejectReason = /* M5 */ | 'notInRoster' | 'noParking' | 'aiOnly';
type SimEvent = /* M4, M5 */
  | { type: 'aiScript'; player; script: string }                     // a script's actions ran
  | { type: 'aiBuildChosen'; player; template: string; pos: Vec2 }
  | { type: 'aiTeamQueued' | 'aiTeamActivated' | 'aiTeamDisbanded'; player; team: string; instance: number }
  | { type: 'aiFlag'; player; name: string; value: boolean }
  | { type: 'aiCounter'; player; name: string; value: number }
  | { type: 'playerDefeated'; player; tick: number }
  | { type: 'gameOver'; winners: PlayerIndex[]; tick: number }
  | { type: 'parked' | 'tookOff' | 'landed'; aircraft; airfield }
  | { type: 'decoyLaunched'; source; missile: ObjectId | null }
  | { type: 'aflame' | 'extinguished'; id };
```

`ai.*` commands from a human source are rejected `aiOnly`.

### 6.3 Vision and victory services

```ts
type CellShroud = 'clear' | 'fogged' | 'shrouded';
type ObjectSight = 'visible' | 'fogged' | 'hidden';    // fogged = last-seen ghost (structures only)
interface VisionService {                             // D
  cellsX: number; cellsY: number; cellSize: number;   // partition cells (40)
  cell(player: PlayerIndex, cx: number, cy: number): CellShroud;
  sightOf(player: PlayerIndex, obj: SimObject): ObjectSight;   // includes the stealth rule
  isVisible(player: PlayerIndex, obj: SimObject): boolean;     // replaces partition.visibleTo
  everSeen(player: PlayerIndex, obj: SimObject): boolean;
  revealAll(player: PlayerIndex, permanent: boolean): void;
  writeHash(h: HashWriter): void;
}
interface VictoryService { isDefeated(p: PlayerIndex): boolean; winners(): PlayerIndex[] | null; }
// Status names added in P0 (packs simConditions): 'stealthed', 'detected', 'disguised', 'aflame', 'burned', 'parked'.
```

Targeting uses `vision.isVisible(attackerOwner, target)` for auto-acquire and for the AI's victim choice; explicit player attack orders on a target that becomes hidden continue as EA does [port the exact rule from `AIUpdate`/`PartitionFilterIsVisible`; unverified which states drop the target].

### 6.4 Content v3 and the skirmish AI shape

```ts
interface SkirmishAiDef {                    // one per faction (rules kind `skirmishAi`, id = faction id)
  faction: string;
  sideInfo: { gatherers: { easy: number; normal: number; hard: number }; baseDefense: string | null; skillSets: string[][] };
  buildList: { template: string; pos: Vec2; angleDeg: number; rebuilds: number; initiallyBuilt: boolean; automatic: boolean }[];
  teams: AiTeamDef[];
  scripts: AiScriptDef[];                    // flattened; group activity folded into `active`
  objectLists: { name: string; templates: string[] }[];
  attackPrioritySets: { name: string; defaultPriority: number; entries: { template: string; priority: number }[] }[];
  unsupported: { kind: string; scripts: number }[];   // ledger copy for the runtime report
}
interface AiTeamDef {
  name: string; units: { template: string; min: number; max: number }[];
  priority: number; successIncrease: number; failureDecrease: number; maxInstances: number;
  productionCondition: string | null; onCreate: string | null; genericHooks: string[];
  initialIdleTicks: number; autoReinforce: boolean; recruitable: boolean; executeActionsOnCreate: boolean; aggressiveness: number;
}
interface AiScriptDef {
  name: string; active: boolean; oneShot: boolean; difficulties: ('easy' | 'normal' | 'hard')[];
  subroutine: boolean; delayTicks: number;
  when: AiCondition[][];                     // OR of ANDs
  then: AiAction[]; otherwise: AiAction[];
}
type AiCondition = { kind: string; args: AiArg[] };   // engine kinds, e.g. 'counter', 'flag', 'builtByPlayer', 'hasObjectCount', 'credits'
type AiAction = { kind: string; args: AiArg[] };      // e.g. 'buildBuilding', 'buildDefenseFront', 'buildSupplyCenter', 'teamGuardArea'
type AiArg = number | string | boolean | { cmp: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne' } | { area: AreaToken } | { player: PlayerToken } | { team: TeamToken };
type AreaToken = 'myInner' | 'myOuter' | 'enemyInner' | 'enemyOuter' | { map: string };   // [Skirmish]… tokens and map area names
```

`GameData.ai` gains the globals of 3.1 (`structureTicks`, `teamTicks`, `wealthy`, `poor`, rates, `teamResourcesToStart`, `maxRecruitRadius`, `baseDefenseExtraDistance`, `rotateBases`, `supplyCenterSafeRadius`, `rebuildDelayTicks`, `dozerBoredRadiusModifier`, `crushesInfantry`). `gameData.vision` gains `unlookPersistTicks` (150), `fogAlpha`, `shroudAlpha`. `TemplateDef` gains `parking? {rows, cols, runways[{start, end}], slots[{hangar, parking, prep}], heliPad, healPerTick, approachHeight}`.

### 6.5 Snapshot v3

- Encoded **for one viewing player** (the worker's local player; scenarios and tests can encode for any). Objects the viewer cannot see are omitted; fogged structures are sent from a per-viewer ghost table (last-seen template, pose, health, construction), flagged `ghost`.
- Per object: `sight u8`, `veterancy` (exists), `stealthOpacity u8` (friendly stealthed objects; 0 in the gate), `aflame` flag.
- Shroud grid side channel: `cellsX × cellsY` bytes (0 clear, 1 fogged, 2 shrouded), sent when any cell changed, run-length encoded [Tournament Desert ≈ 50 × 50 cells, unverified exact size].
- Player block: `defeated`, `color`, `kind` (human or ai), `difficulty`.
- The world hash is unchanged by encoding; vision state joins the world hash (P0 re-record, 6.8).

### 6.6 Roster filter

`SimContent.roster: { objects: Set<string>; upgrades: Set<string> } | null` from the scenario or skirmish setup (`roster: "content/rosters/zh-core-m6.json"`). `commands/availability.ts` returns `notInRoster` (button `hidden`) for a `unitBuild`, `dozerConstruct`, `playerUpgrade` or `objectUpgrade` outside it; the AI's team and build-list choices go through the same check, so it cannot build what the player cannot.

### 6.7 Map v1 and scenario v2

- `gen.map/1`: `areas[]` = `{name, points: Vec2[], water: boolean, river: boolean}` from polygon triggers; v0 maps read as `areas: []` (converter is "add an empty list"; a re-import fills them).
- `gen.scenario/2`: `players[]` gain `ai?: {difficulty}`, `color?`; top-level `roster?`; `skirmish.players[]` gain `ai`; replay option `controllers`; new checks: `victory {winners?, defeated?, minTick?, maxTick?}`, `aiEvent {player, type, where?, nth?, minTick?, maxTick?}`, `aiState {player, counter|flag, is|min|max, atTick}`, `sight {viewer, ref, is, atTick}`, `cell {viewer, pos, is, atTick}`, `order {events: [{event, where}...]}` (events occur in this order); every check kind gets a failing case in `tests/scenario/runner.test.ts` (M4 rule).

### 6.8 Hash policy

One planned re-record in P0 (vision joins the world hash; controller hash is new and separate). Outcome expectations of every M4 and M5 scenario must pass unchanged first.

---

## 7. Design by area

### 7.1 Skirmish AI player (A, `aiplayer/*`)

**Rule engine** (`ruleEngine.ts`). Per AI player: counters, flags, timers (frames remaining; `SET_TIMER` seconds, `SET_MILLISECOND_TIMER` ms), script activity and one-shot state, per-script next-evaluation tick (first at `rng.int(0, 60)` when `delayTicks > 0`, then every `delayTicks`), subroutine calls, team-context evaluation (`<This Team>` iterates the team instances named in conditions, as `ScriptEngine.cpp:6935–7010`), difficulty filter, "otherwise" actions. Evaluation order: scripts in file order each tick (step 0), then the player AI (below). Unknown kinds: condition false, action no-op, reported once per kind (`aiUnsupported` event).

**Conditions** (`conditions/*`, one file per family): `always`, `counter`, `flag`, `timerExpired`, `builtByPlayer` (any completed object of the template ever built and alive [port exact meaning from `ScriptConditions.cpp`]), `hasObjectCount`, `credits`, `powerPercent`, `hasPower`, `noPower`, `startPositionIs`, `namedNotDestroyed` (named teams/objects of the AI's own setup), `teamHasUnits`, `teamInsideArea` (partially/entirely/outside), `valueInArea` (enemy build-cost sum in an area), `unitTypeInArea` (object list in area, comparison), `supplySourceSafe`, `playerFaction`, `builtUpgrade`, `teamDestroyed`, `allDestroyed`, `unitHealth`, `acquiredScience`; `specialPowerReady`, `techBuildingWithinDistance` and `unownedFactionUnitExists` evaluate false in the gate (no powers, tech or capture).

**Player actions** (`actions/player*.ts`): `buildBuilding` (mark the first unbuilt build-list entry of that template priority, `AISkirmishPlayer.cpp:415–461`), `buildStructureFront/Flank`, `buildDefenseFront/Flank` (3.1 placement), `buildSupplyCenter` (nearest safe supply source with ≥ min cash, `AIPlayer::buildBySupplies`), `buildUpgrade` (find a building with the button, issue `upgrade`), `buildTeam`, `giveMoney` (`ai.giveMoney`), `sellEverything`, `enableBaseConstruction` / `enableUnitConstruction`, counters, flags, timers, enable/disable script, `callSubroutine`, `objectListAdd` (folded at import), `setAttackPrioritySet` (data), `useCommandButton` on the player's default team (issue the matching command on an owned object with that button, through availability).

**Player AI** (`base/*`, `economy.ts`, `teams/*`, `enemy.ts`) ports `AIPlayer` and `AISkirmishPlayer`: build-list adjust and rotation, base centre and radius, `processBaseBuilding` (rebuild delay, resume with another dozer, power forcing, priority, one structure per pass, poor/wealthy timer), `buildStructureWithDozer` (legality flags as EA, 120-cell skirmish spiral, `ai.teleport` when unreachable), dozer queue and replacement, supply trucks to desired gatherers, repair of damaged structures, team building (3.1), work orders, recruit, ready queue with the 60 s activation rule, reinforcement, team instances and membership (AI state, keyed by object id), priority success and failure adjustments, enemy acquisition every 150 ticks.

**Team behaviours** (`behaviours/*`, A2 overflow): `guardArea` (inner/outer perimeter and map areas; uses the new `guardArea` state), `hunt`, `attackArea`, approach paths (move to the closest waypoint of `<path><n>` for the *enemy's* start, then follow it [unverified which start index EA uses: port from `ScriptActions.cpp`]), sequential scripts (`TEAM_EXECUTE_SEQUENTIAL_SCRIPT`: run a subroutine's actions one at a time, waiting for each team order to finish), merge into team, stop and disband, load and exit transports, move towards nearest object type, partial and full command-button use, attack priority sets (combat reads `setAttackPriority`), victim choice by difficulty (`AIStates.cpp:5960–6020`).

**Unit AI states** (`ai/states/hunt.ts`, `guardArea.ts`): `hunt` ports `AIHuntState` (scan for the nearest visible enemy within a growing radius, attack, repeat; falls back to the enemy base) [port details]; `guardArea` reuses M4 guard with a polygon instead of a circle.

**Debug** (`debug.ts`): `aiDebug(world, player)` query: counters, flags, timers, wave, active teams, queue, next build; events listed in 6.2.

### 7.2 Air (B)

- `parkingPlace` (`airfield/*`): slots from imported bones (3.6), each with hangar start, parking spot, prep point, its runway's start and end; reservation by aircraft id; production exit (new aircraft appear at the hangar start and taxi to the parking spot; helicopters at `HeliPark01`); `train` of a jet is rejected `noParking` when every slot is taken (EA `ParkingPlaceBehavior::hasAvailableSpaceFor` through `canMakeUnit`) [port]; heal parked aircraft `10 HP/s` (`1/3` per tick); one take-off or landing per runway at a time; reload ammo while parked [port the reload rule from `JetAIUpdate`].
- `ai.jet` full (`ai/jet/*`, ports `JetAIUpdate.cpp` 2,629 LOC): states taxi to prep, take-off roll on the runway with `takeoffPauseMs`, climb, attack (clip, return for ammo), return to base when idle or out of ammo, landing approach at `approachHeight`, landing, taxi to parking, parked; commands while taxiing are stored (as the Chinook); `outOfAmmoDamagePerSecondPercent`; helicopters keep heli mode but gain return-to-pad.
- `wings` locomotor (`move/wings.ts`): EA `Locomotor::moveTowardsPositionWings` (minimum speed, turn radius, lift) and the 3-D orientation the M4 locomotor lacks (bank on turns, pitch on climb) [port]; `locomotor.ts` dispatches by appearance.
- `slowDeath.jet` and `.helicopter`: spiral, fall, crash OCLs at ground contact, blade fly-off for helicopters (`JetSlowDeathBehavior.cpp`, `HelicopterSlowDeathUpdate.cpp`).
- `countermeasures`: when an enemy missile targets the owner, launch volleys of flare objects from `Flare` bones; each missile is diverted to a flare with probability `EvasionRate` after `MissileDecoyDelay` (logic RNG); `ai.missile` gains the decoy hook.
- `assistedTargeting` (Patriot): batteries that see a target assist an allied battery's attack by firing its assist weapon [port].
- Continuous fire (`combat/weaponSet.ts`): EA `ContinuousFireOne/Two/Coast` rate-of-fire stages on the weapon (Gattling) [verify the weapon natives exist in `gen.rules/2`; C maps them otherwise].
- `fireWeapon` / `switchWeapon` commands (`commands/weapon.ts`): fire a specific slot once (Comanche rocket pods), lock a slot (Ranger flash-bang), through command availability.
- **Tick budget** (`path/*`, `spatial/partition.ts` hot paths, `move/*`): profile `zh/m6-ai-usa-china-normal` and `synthetic/stress-200`; remove per-tick allocations, cache partition queries, bound the pathfinder per tick as EA (5,000 cells); no change to outcomes (hash-neutral optimisations only, each with its own commit; any hash change needs a reason).

### 7.3 Ground module types and importer v3 (C)

**Importer first (merge on day 1–2).**
1. `gen.rules/3` with validators and regenerated schemas; `docs/formats/ruleset.md` v3; `migrate-rules --to 3` (re-runs v3 mappers on v2 `unmapped`; parking geometry and the skirmish AI need `--data`, as dock bones did).
2. Component configs for every M6 type in 4.1 plus `stealth` and `stealthDetector` (mapped now so M6b needs no bump), weapon continuous-fire natives if missing.
3. Parking geometry from the airfield bones (same pivot reader as M5 dock bones).
4. `skirmishAi` kind: AIData side info and build lists (template names → ids), team templates from `ScriptTeams`, scripts from `PlayerScriptsList` for every playable faction's skirmish player (`Skirmish<Faction>` → faction id), compiled to the engine vocabulary (6.4): comparison enums, parameter kinds, `<This Player>` / `<This Player's Enemy>` / `<This Team>` tokens, `[Skirmish]My/EnemyInner/OuterPerimeter` area tokens, object lists folded into data, attack-priority sets folded into data, `teamSkirmish<Faction>` → the player's default team token. Every script lands in `scripts` (supported) or is listed in `unsupported` with its kinds; `threat-command import` prints the ledger and exits 1 only on a parse failure.
5. `gen.map/1` areas from polygon triggers.
6. Skin: `audio/events.json` (from `SoundEffects.ini`, `Voice.ini`, `Speech.ini`/`Eva.ini` [file names unverified]: event → files, volume, limit, priority, type), WAV files copied (PCM verified for sampled files; any non-PCM file is converted or reported), `ui` additions (`SCVeter1..3`, player colours from `Multiplayer.ini` [unverified file]).
7. Real-data tests: `ai.real.test.ts` with an independent oracle (`oracle/aiOracle.ts`: reads the scb and `AIData.ini` through `@threat-command/formats` only, not the mappers) asserting team counts (103 / 116), script counts per list, wave timing numbers (3.2), build-list entries and positions, gatherer counts; row counts asserted so an empty table cannot pass.

**Then ground types.** `flammable` (aflame status and burn damage on the `flame` damage type thresholds [port `FlammableUpdate`]; burned death type), fire fields and `fireWeapon.periodic`, `death.fireWeapon`, `squish` (crusher level > crushable level on collide, `crushed` death; `AICrushesInfantry` read by A), `horde` (count allies of the kind within the radius every update; set the `horde` bonus condition; Nationalism's bonus via the existing weapon-bonus table), `propagandaTower` (heal and bonus pulse within radius; Subliminal upgrade), `container.heal` (barracks heals contained infantry, ejects at full health), `autoFindHealing` (AI-controlled damaged infantry go to the nearest healing container when idle), `onCreate.veterancy` (grant a level when the player owns a science; inert without sciences), `onCreate.lockWeapon`, fences (`setup/mapObjects.ts` spawns objects with `fence` natives as immobile obstacles marking the fence cells, `AIPathfind.cpp:4131–4138`).

### 7.4 Vision, victory and the client (D)

**Vision** (`vision/*`): per-player shroud on partition cells with looker counts (3.5); objects look on create, on moving to a new cell, on ownership and status change; undo queue with `unlookPersistTicks`; allies share; reveal-to-all range; under-construction radius; stealth rule (stealthed and not detected → hidden from enemies; nothing in the gate is stealthed, so this is a hook with tests on a fixture template); `sightOf` and ghost bookkeeping for structures per viewer; `revealAll` on defeat; build-legality `shroud` check becomes real (human players only, as EA); vision state in the world hash.

**Victory** (`victory/*`): 3.4 exactly; `playerDefeated`, `gameOver`; defeated players' units destroyed and containers emptied.

**Client** (`packages/client/**`, `apps/game/**`):
1. **Protocol v3** (snapshot v3, shroud grid, ghosts, player block), worker filters by viewer.
2. **Shroud renderer**: a per-cell R8 texture (one texel per partition cell, linear filtering) multiplied into the terrain, water and object shaders: clear 1, fogged `127/255`, shrouded 0; objects hidden by the snapshot simply do not exist client-side; ghosts drawn desaturated.
3. **Minimap** (replaces the dot panel): terrain image baked once per map from the look data and heights; owner-coloured objects (structures larger), shroud and fog, the camera's ground trapezoid, click and drag to move the camera, right-click to issue a move or attack at that point, attack pings from `damaged` events on own objects (EA "unit under attack" radar event) [throttle rule unverified]; shows nothing while the player has no radar (M5 state).
4. **Start screen and setup**: title → Skirmish; map list with minimap preview and player count; up to the map's player count of slots, each Human (one) / Easy / Medium / Hard AI / closed, side USA or China, colour (8, unique), start position (or random), starting money (choices from data [unverified]; default 10,000); roster "Core (M6)" fixed for now; `?map=…&ai=normal&faction=…` params for QA. New compared with M5: AI slots and difficulty, colours, more than two players, start screen, map preview; M5 already has map choice, side, start position, money and the inert base (which becomes "Closed / inert" for tests).
5. **End-of-game screen** on `gameOver` or local defeat: Victory / Defeat, game time, per player units built, lost, killed, structures built, lost, money earned (counted client-side from events), buttons "Watch" (keep observing) and "Return to setup".
6. **Polish the gate needs**: control groups (Ctrl+1..9 assign, 1..9 select, double-tap centres the camera, Shift+number adds), button hotkeys from the command-set labels (M5 has the underline index), health bars only for selected, hovered or damaged-and-own objects (EA `ShowObjectHealth`), veterancy chevrons (`SCVeter1..3`) above units, muzzle flashes on fire (show the muzzle-flash nodes for a few frames on `weaponFired`, per barrel, M1 hides them at rest), turret aim (exists; verify against firing), projectiles drawn from their skin bindings without health bars or selection rings, aircraft banking from the snapshot pose, fences and civilian structures disappearing when destroyed, construction scenery clearance (M5), selection of only visible objects, AI debug overlay (`?debug=ai`).
7. **Audio** (recommended in scope, decision M6-D6): Web Audio with one context, events mapped to sounds: unit select / move / attack acknowledgements, weapon fire (`weaponFired`), deaths, building and unit ready, EVA lines (base under attack, low power, building complete, unit ready); 2-D panning and distance attenuation from the camera target; per-event `Limit`; a mute toggle; no music in the gate (MP3 tracks exist and can follow).
8. **Instancing** (last step; phase 2 tunes): share geometry and materials per template-state-part; rigid meshes as `InstancedMesh` per unit part (turret and barrel stay per-instance transforms), structures and static placements as thin instances, skinned infantry cloned for now with skeleton sharing measured first, baked vertex animation only if 4K frame time misses its target [Babylon `BakedVertexAnimationManager`, unverified fit].

---

## 8. Gate scenarios (the conformance suite for M6)

Expectation bases are arithmetic from the data (section 3). Synthetic twins on `fixture:skirmish` (a two-faction mini roster, an airfield with bones, a jet, a tiny AI plan in engine vocabulary, a map with areas and approach waypoints) run in CI with the same shapes.

| File (owner) | Setup | Expectations and basis |
|---|---|---|
| `zh/m6-a-ai-opening-n` (A) | Tournament Desert, USA Normal AI at start 1, an inert human base at start 2, roster core | `ai.giveMoney +2,200` at tick ≤ 2 (3.2); first `aiBuildChosen` = `AmericaPowerPlant` at tick ≤ 61 (pass every 60 ticks, `StructureSeconds 0`; initial timer values [unverified], the coder pins them from the constructors) at the build-list entry rotated by `3π/4` about the command centre (± 1, or the spiral result if blocked, reported); `constructionBegan→Completed` of it = 600 ± 1 (10 s × 30 × 2, the 0/0 power quirk of M5 S1, since the AI has only a command centre); `order`: power plant completed < supply centre placed and barracks placed < supply centre completed < war factory placed; harvesters = 3 (gatherers 2 + the free one, `AIPlayer.cpp:216`) within supply-centre completion + 2 × 300 (Chinook 10 s at ratio ≥ 1) + 150 ticks of AI timer slack [slack unverified] |
| `zh/m6-a-ai-waves-n` (A) | as above, run 9,000 ticks, controllers live | `aiCounter _ESCALATION` = 1 first at tick ∈ [0, 60]; value at tick T ∈ [⌊(T − 60) / 300⌋ + 1, ⌊T / 300⌋ + 1]; first `aiFlag _LAUNCH_ATTACK true` at tick ∈ [5,400, 5,460] (escalation ≥ 15 at r₁ + 4,200; "Set" every 150 from r₂; "Execute" every 2,700 from r₃, all r ∈ [0, 60]); second launch exactly 2,700 after the first; the first activated wave team's composition equals its template after roster filtering (e.g. `USA N 1ST Wave Rangers`: 3 Rangers) |
| `zh/m6-a-ai-waves-e` and `-h` (A) | Easy and Hard | Easy (20 s / 5 s / 210 s): escalation ≥ 15 at r₁ + 8,400, "Set" by 8,610 at the latest, "Execute" evaluations at r₃ + 6,300k, so first launch ∈ [12,600, 12,660]; Hard (10 s, threshold 1, 5 s, 30 s): first launch ∈ [0, 960]; Hard money +15,000 when escalation reaches 40 |
| `zh/m6-a-ai-difficulty` (A) | three AIs at once on a 4-player map, Easy, Normal, Hard, no enemies nearby | each runs only scripts flagged for its difficulty (`aiScript` events never name a script without that flag); victim choice vector per difficulty |
| `zh/m6-a-ai-rebuild` (A) | AI Normal with a completed barracks; `debug.kill` it | the barracks entry is rebuilt no earlier than 900 ticks (`RebuildDelayTimeSeconds 30`) after its death, at the same build-list position |
| `zh/m6-ai-usa-china-normal` (A) | USA Normal vs China Normal on Tournament Desert, up to 72,000 ticks (40 min) | determinism: identical world and controller hashes in Node twice and Chrome once; command-replay with controllers off gives identical world hashes; both AIs place ≥ 6 structures and launch ≥ 2 waves; `gameOver` before tick 72,000 [behavioural bound, measured once and recorded with a reason]; no `aiUnsupported` from a supported kind |
| `zh/m6-ai-china-hard-vs-usa-easy` (A) | Hard China vs Easy USA | China wins (`victory winners [China]`) before tick 54,000 [behavioural bound] |
| `zh/m6-b-raptor-sortie` (B) | USA airfield + plant + war factory; train a Raptor | Raptor `parked` in slot 1; attack an enemy tank 1,500 away: `tookOff` from runway 1, `weaponFired` count per sortie = the Raptor weapon's clip size (data), returns and `landed`, `parked`, reloaded within the reload time (data); a 5th jet `train` while 4 are parked or airborne-with-slot is rejected `noParking` (rows 2 × cols 2) |
| `zh/m6-b-airfield-heal` (B) | parked Raptor at 50 % health | +10 HP per 30 ticks (± 1 per 30) until full |
| `zh/m6-b-countermeasures` (B) | synthetic twin with 1,000 missiles at an upgraded Comanche; zh variant with Tank Hunters | diverted fraction 0.30 ± 0.03 (EvasionRate); 3 volleys of 2 flares 30 ticks apart, then 120 ticks reload |
| `zh/m6-b-jet-crash` (B) | MiG killed in flight | falls (z decreases monotonically after death), crash OCL fires on ground contact, `objectDestroyed` |
| `zh/m6-c-napalm-burn` (C) | MiG napalm on Red Guards | burned deaths (`objectDied deathType burned`); a structure set aflame takes 3 per 15 ticks for 150 ticks then `extinguished` |
| `zh/m6-c-horde` (C) | 5 Red Guards within radius 30 vs 4 | `horde` bonus condition on all 5 within 30 ticks of grouping (update 1,000 ms); none with 4 |
| `zh/m6-c-crush` (C) | Overlord drives through 3 Red Guards | 3 `crushed` deaths; a Crusader does not crush an Overlord (levels from data) |
| `zh/m6-c-barracks-heal` (C) | damaged Ranger enters a USA barracks | health rises by the container's heal rate (data) and the Ranger exits at full health |
| `zh/m6-c-fences` (C) | a map with fences (one of the 31) | fence cells are obstacles; a path around them exists and none crosses them |
| `zh/m6-d-shroud` (D) | Ranger at a point, enemy watcher elsewhere | cells within its shroud-clear range (data) clear for its owner at tick 1; after it moves 600 away those cells stay clear 150 ticks (`UnlookPersistDuration 5000`), then fogged; the enemy's cells there stay shrouded; an enemy tank inside the Ranger's range is `visible`, outside it `hidden`; a seen enemy structure is a `fogged` ghost after the Ranger leaves |
| `zh/m6-d-victory` (D) | two players; kill every counting structure of player 2 except none, with its Patriot and 5 tanks alive | `playerDefeated 2` within 1 tick of the last counting structure's destruction; `gameOver winners [1]`; with one China speaker tower left instead, not defeated (it counts, 3.4) |
| `zh/m6-d-browser-game` (D) | the walkthrough's recorded command log (section 10 criterion 3) | the same world hashes headless and in Chrome; ends in `gameOver` |
| `synthetic/m6-*` | `fixture:skirmish` twins, plus `determinism-m6` (two fixture AIs, 18,000 ticks) | CI; per-tick hashes recorded; Node twice and Chrome once |

---

## 9. Cross-cutting concerns

- **Security and privacy:** unchanged (loopback plus tailnet front doors, dev data plugin dev-only and read-only, no EA data in the repo, audio and images stay in `packs/`). Fairness: shrouded enemies never reach the client.
- **Infrastructure:** no new ports or services; 7110/7111 and 7100/7101 stay live; QA on 7120–7139; `./deploy-dev.sh --restart-only` after the client merge and curl both front doors. Secrets none, auth none, LLM none, prod none (M4 D12).
- **Observability:** `ai*` events, `aiDebug` query and overlay, import ledger of unsupported script kinds, runtime `aiUnsupported` once per kind, scenario runner prints AI counters, flags and team queue on failure; `--trace-ai <player>` prints scripts that fire.
- **Resilience:** a controller that throws pauses the sim with the error shown (as component errors in M4); the worker never posts hidden objects even on error paths.
- **Performance:** controllers run once per tick but most AI work is on EA's 2 s and 5 s timers; conditions over areas use partition queries; vision updates only cells of objects that changed cell; shroud grid posted only on change.
- **Determinism:** controllers use `world.rng` only, iterate players and teams by index and id, store team membership by object id; vision iterates by id; ghost tables per viewer are not hashed (presentation) but vision cells are.

---

## 10. Acceptance criteria (the gate)

1. `npm run scenario -- packages/sim/scenarios/synthetic` passes every scenario (M4–M6) in CI; `GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS"` passes every M4–M6 Zero Hour scenario on solar.io's install, including the AI-vs-AI matches.
2. In Chrome (`?scenario=`), `zh/m6-a-ai-waves-n`, `zh/m6-ai-usa-china-normal` (first 18,000 ticks), `zh/m6-b-raptor-sortie`, `zh/m6-d-shroud`, `zh/m6-d-browser-game` and `synthetic/determinism-m6` produce the hashes recorded headless; `zh/m6-ai-usa-china-normal` replayed with controllers off gives the same world hashes.
3. **Agent Brave walkthrough** on a QA port, Tournament Desert, USA (human) vs China Medium AI, core roster, $10,000: (a) setup screen shows AI difficulty and colours, start screen to game; (b) manual play for 5 game minutes: build power, barracks, supply centre, war factory, airfield; see the AI's first structures appear under the fog only once scouted; see its first wave launch (the AI debug overlay shows `_LAUNCH_ATTACK` at 180–182 s game time, section 8), arrive and fight it; train a Raptor and watch take-off, attack, return and landing; screenshots of shroud, fog ghosts and the minimap; (c) `?autopilot=hard` (a Hard AI controller takes the human slot, decision M6-D7) plays on until `gameOver`; the end screen shows Victory or Defeat with stats; (d) the recorded command log replays headless to the same final hash; console free of errors, tabs closed. solar.io then plays one game himself for the feel check (fidelity layer 4).
4. `threat-command import --profile stock` writes `gen.rules/3` and `gen.map/1` with 0 unaccounted lines and 0 unresolved references; the import ledger lists every unsupported script kind with counts and none of them is used by a gate-relevant script group (Escalation, Build Conditions, Base Building, Attack Waves, Generic Attack, Generic Behavior, Alert, Upgrades, Paper Work, Combat Zone); `migrate-rules --to 3 --data` equals a fresh import byte for byte; `ai.real.test.ts` passes with its row counts.
5. Performance measured and recorded in the merge note: tick mean and p95 for `zh/m6-ai-usa-china-normal` and `synthetic/stress-200` before and after B's work; client fps at 1080p and 4K with both armies; targets of 2.2 met or the gap stated with the profile.
6. Every M6 component has `docs/components/<name>.md` with vectors a test reads; `docs/formats/{ruleset,maps,scenario,audio,ui}.md` updated.

---

## 11. Test strategy

As M4 and M5: synthetic fixtures built in code; each acceptance criterion has a named test the coder has shown to fail by breaking the mechanism, with the evidence in the merge note; test counts asserted with `scripts/assert-test-count.mjs`; vectors in `tests/vectors/<component>.json`; never phrase an expectation in terms of the constant it pins; expectations never come from a sim run (the two behavioural AI-vs-AI bounds are marked as such and recorded once with a reason).

**AI-specific:** (1) the purity test runs every AI scenario with the controller's world view behind a throwing proxy; (2) command-replay equivalence (controllers off) on every AI scenario; (3) rule-engine vectors (delay offsets drawn from a seeded RNG, one-shot, enable/disable, subroutines, team context, otherwise actions); (4) a compiled-plan golden test on synthetic scb bytes built in the test (no EA data), and real-data counts in `ai.real.test.ts`; (5) the AI's build and train go through command availability, proven by a roster-filter test.

### 11.1 Mutations that must make named tests fail (each reported)

| # | Owner | Mutation | Must fail |
|---|---|---|---|
| 1 | P0 | Controller commands applied after human commands instead of before | command-order unit test |
| 2 | P0 | Controller hash folded into the world hash | command-replay equivalence on `determinism-m6` |
| 3 | P0 | Roster filter skipped for the AI | roster test (AI never places an out-of-roster structure) |
| 4 | A | Controller writes to the world directly (e.g. `money +=` instead of `ai.giveMoney`) | purity proxy test; command-replay equivalence |
| 5 | A | Delayed scripts start at tick 0 (no random first offset) | rule-engine vector with a fixed seed (offset 37 → first evaluation 37) |
| 6 | A | Difficulty flags ignored | `m6-a-ai-difficulty` |
| 7 | A | Wave "Execute" treated as one-shot | `m6-a-ai-waves-n` second launch at +2,700 |
| 8 | A | Build-list rotation omitted | `m6-a-ai-opening-n` first placement position |
| 9 | A | Power plant not forced when under-powered | base-building vector (under-powered AI picks the power entry over a priority barracks) |
| 10 | A | Highest-priority team not preferred (uniform draw over all candidates) | team-selection vector |
| 11 | A | `MaxInstances` ignored | team test: a second instance of a max-1 team is never queued |
| 12 | A | Desired gatherers without the +1 freebie | opening scenario harvester count 3 |
| 13 | A | Rebuild delay ignored | `m6-a-ai-rebuild` |
| 14 | B | Parking capacity unchecked | `m6-b-raptor-sortie` 5th jet rejected |
| 15 | B | Jet never returns for ammo | sortie `landed` and reload |
| 16 | B | Evasion rate applied twice per missile or never | countermeasures fraction 0.30 ± 0.03 |
| 17 | B | Parked heal per second applied per tick | airfield-heal +10 per 30 ticks |
| 18 | B | Wings locomotor allowed below minimum speed (hovers) | wings vector (speed never below min while airborne) |
| 19 | B | Tick-budget optimisation changes behaviour | hashes of every M4–M6 synthetic scenario unchanged |
| 20 | C | Mapper leaves an M6 key in `unmapped` and the sim falls back to a default | mapper test; `m6.real` row; scenario amount (e.g. horde count 5) |
| 21 | C | Script compiler swaps comparison operands (`≥` as `>`) | compiled-plan golden test; waves-n launch window |
| 22 | C | Horde counts enemies too | horde scenario with 4 allies and 1 enemy |
| 23 | C | Crush ignores levels | crush scenario (Crusader crushes an Overlord) |
| 24 | C | Fences not obstacles | fence path test |
| 25 | D | Unlook applied immediately (no 150-tick persistence) | `m6-d-shroud` |
| 26 | D | Allies not sharing vision | vision unit test with two allied players |
| 27 | D | Victory counts every structure, not only `mpCountForVictory` | `m6-d-victory` Patriot case |
| 28 | D | Snapshot sends hidden enemies | protocol test (no hidden enemy ids in the buffer for the viewer) |
| 29 | D | Minimap draws objects the viewer cannot see | minimap model test |
| 30 | D | Control group recall selects dead or hidden objects | input test |

Equivalent mutants to state, not count: `RotateSkirmishBases` (stock No, so the 3×3-grid angle cannot be seen on stock data; a synthetic plan sets it); `Wealthy` / `Poor` structure rates with `StructureSeconds 0` (0 ÷ rate is 0 on stock data; the synthetic plan uses 5 s).

---

## 12. Work packages

Four coders after phase 0, on the files of 5.2. **Merge early**, each with a first vertical slice in its first day: **A** rule engine + counters/flags/timers + `buildBuilding` on `fixture:skirmish` (the AI places its first power plant); **B** `parkingPlace` slots and the aircraft production exit (a jet appears parked); **C** `gen.rules/3` with the `skirmishAi` kind and parking geometry (real plans for A, real slots for B); **D** vision cells and the snapshot v3 viewer filter (the client stops seeing hidden objects).

### Phase 0 — contracts, controller step, schema types, roster filter, fixture (orchestrator or one coder, ≈ 3 days)

0. **M5 follow-up check:** the integration merge is in `main`; every `m5-*` scenario passes synthetic and zh with `GEN_REAL_REQUIRED=1`; the Chinook lands, the supply centre's free harvester spawns, passengers fire, enter/evacuate/exit work in the browser; the browser economy loop was shown; map-placed civilian structures are pathfinder obstacles (M5 sweep) [verify]. Anything missing is finished here first.
1. `contracts.ts` additions (section 6) and `index.ts` exports; status names; `@threat-command/packs` v3 types and component config types and descriptors for every M6 type (C refines with a note); `gen.map/1` and `gen.scenario/2` types and validators.
2. Kernel: controllers (step 0, `issue`, source tagging, log, controller hash, replay option), new command types with stub handlers (`hunt`, `guardArea`, `attackArea`, `followPath` → A; `fireWeapon`, `switchWeapon` → B; `ai.*` and `debug.reveal` real), `aiOnly` rejection, roster filter in `commands/availability.ts`, vision and victory service stubs (everything visible, nobody defeated), snapshot v3 layout with the viewer filter calling `vision.sightOf`, tick step 7 (victory).
3. Content compiler v3 fields (6.4), reading `gen.rules/3` and v2 with defaults (no AI, no parking).
4. `tests/fixtures/skirmish.ts` with `fixture:skirmish`: a mini two-faction roster (command centres, dozers, power plants, barracks, supply centres, war factories, airfields with literal parking geometry, two infantry, two tanks, a jet, a helicopter), a 120 × 120-cell map with start waypoints, approach paths `Center1/2`, `Flank1/2`, `Backdoor1/2` and areas `InnerPerimeter1/2`, `OuterPerimeter1/2`, `CombatZone`, and a tiny AI plan per faction in engine vocabulary (escalation every 10 s, one wave, two teams, three build-list entries) with literal values.
5. `content/rosters/zh-core-m6.json` (section 4), and the browser worker loading it.
6. Re-record the M4 and M5 golden hashes once (vision joins the world hash) with a commit message saying so; outcome expectations must pass unchanged.
7. This plan as `docs/plans/milestone-6.md`, ADRs for section 14, `docs/formats/scenario.md` v2, stubs for every new spec page.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim packages/packs --reporter=json --outputFile=.scratch/p0.json \
 && node scripts/assert-test-count.mjs .scratch/p0.json <count at P0 start + 60> \
 && npm run scenario -- packages/sim/scenarios/synthetic \
 && GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS" \
 && npx vite build apps/game --logLevel error
```
(The orchestrator writes the real count into this line at P0 start, as M5 did.)

### WP-A — Skirmish AI player (≈ 28; A2 overflow ≈ 5 of it)

**Provides:** `aiplayer/**`, `ai/states/{hunt,guardArea}.ts`, handlers for `hunt`, `guardArea`, `attackArea`, `followPath`, `setAttackPriority` data; specs `skirmish-ai`, `ai-rule-engine`, `ai-teams`, `ai-base-building`, `hunt`, `guard-area`; scenarios `m6-a-*`, `m6-ai-*`.
**Consumes:** P0 controllers and fixture; C's `skirmishAi` kind and map areas for real data; D's `vision.isVisible` for victim choice and hunting (stub = visible); B's airfield for AI jets (AI trains jets only through `train`, so it works with the stub too).
**Order:** rule engine and player-level conditions/actions → base building and economy → teams (queue, recruit, ready, activate) → behaviours and unit states (A2) → enemy acquisition, attack priorities, difficulty → real-data scenarios.

Acceptance criteria:
1. Rule-engine vectors (delay offset, period, one-shot, enable/disable, subroutine, team context, otherwise, difficulty) pass; mutations 5, 6, 7 fail them.
2. Base building: build-list adjust and rotation vector, priority mark, power forcing, rebuild delay, spiral fallback, teleport command; `m6-a-ai-opening-n` and `m6-a-ai-rebuild` pass; mutations 8, 9, 12, 13 fail.
3. Teams: selection by priority with the RNG among equals, max instances, money threshold `0.1 × Σ cost × (min+max)/2`, timeout disband, 60 s activation, reinforcement; mutations 10, 11 fail.
4. `m6-a-ai-waves-{e,n,h}` pass with the windows of section 8; the first activated wave team's composition equals its filtered template.
5. Purity and command-replay equivalence on every AI scenario; mutation 4 fails both; `m6-ai-usa-china-normal` reaches `gameOver` headless.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim/tests/aiplayer packages/sim/tests/ai --reporter=json --outputFile=.scratch/a.json \
 && node scripts/assert-test-count.mjs .scratch/a.json 150 \
 && npm run scenario -- packages/sim/scenarios/synthetic/m6-a-*.json packages/sim/scenarios/synthetic/determinism-m6.json
# integration: GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh/m6-a-*.json packages/sim/scenarios/zh/m6-ai-*.json --packs "$GEN_PACKS"
```

### WP-B — Air and weapons, then the tick budget (≈ 23)

**Provides:** `airfield/**`, `ai/jet/**`, `ai/heli.ts`, `move/{wings,locomotor,physics}.ts`, `combat/death/slowDeath.ts`, `combat/countermeasures.ts`, `combat/projectiles/missile.ts` decoys, `combat/weaponSet.ts` continuous fire, `combat/assistedTargeting.ts`, `commands/weapon.ts`; performance changes in `path/**`, `spatial/partition.ts`, `move/**`; specs `parking-place`, `jet-ai`, `wings`, `slow-death-air`, `countermeasures`, `assisted-targeting`, `continuous-fire`, `weapon-commands`, `tick-budget`.
**Consumes:** P0; C's parking geometry and M6 configs (P0 fixture has literal ones); D's vision for auto-acquire (stub visible).
**Order:** parking and aircraft exit → jet AI with taxi, take-off, return, landing → wings → crashes → countermeasures → assisted targeting, continuous fire, weapon commands → tick budget.

Acceptance criteria:
1. Parking vectors (slot reservation, release on death and on take-off when `keepsParkingSpaceWhenAirborne` is false, runway exclusivity, heli pad); `m6-b-raptor-sortie` and `m6-b-airfield-heal` pass; mutations 14, 15, 17 fail.
2. Wings vectors (min speed, turn radius, bank sign) pass; mutation 18 fails; Comanche behaviour unchanged (M4 `comanche-crossing` hash unchanged).
3. `m6-b-countermeasures` and `m6-b-jet-crash` pass; mutation 16 fails.
4. Continuous-fire vectors (rate stages against fire time, coast) and weapon-command tests through availability pass.
5. Tick budget: the merge note shows before and after `--profile` numbers for `stress-200` and `m6-ai-usa-china-normal`; every synthetic hash unchanged (mutation 19).

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim/tests/{jet,airfield,move,combat,commands,path} --reporter=json --outputFile=.scratch/b.json \
 && node scripts/assert-test-count.mjs .scratch/b.json 260 \
 && npm run scenario -- packages/sim/scenarios/synthetic/m6-b-*.json packages/sim/scenarios/synthetic/heli-ridge.json \
 && npm run scenario -- packages/sim/scenarios/synthetic/stress-200.json --profile
```
(260 includes the M4 and M5 tests of those directories, which must still pass.)

### WP-C — Importer v3, then ground module types (≈ 22)

**Part 1 first (merge on day 1–2):** section 7.3 importer items 1–5 (items 6–7 may follow in a second merge). **Part 2:** `fire/**`, `crush/**`, `horde/**`, `propaganda/**`, `contain/heal.ts`, `ai/autoFindHealing.ts`, `onCreate/*`, fences in `setup/mapObjects.ts`; specs `flammable`, `fire-field`, `death-fire-weapon`, `squish`, `horde`, `propaganda-tower`, `heal-contain`, `auto-find-healing`, `veterancy-create`, `fences`, `ruleset.md` v3, `maps.md` v1, `audio.md`.
**Consumes:** P0 types; nothing from A, B or D (C feeds them).

Acceptance criteria:
1. Every M6 component type has a mapper test with a literal expected config from a hand-written block, every consumed key leaves `unmapped` (mutation 20); real import 0 unaccounted, 0 unresolved; configs validate for all objects.
2. The scb reader parses synthetic bytes built in the test (scripts, groups, conditions, actions, every parameter kind, teams); the compiled-plan golden test passes; mutation 21 fails it; `ai.real.test.ts` asserts 103 and 116 teams, 639 USA+China scripts, the wave numbers of 3.2 and the build lists, with row counts.
3. `migrate-rules --to 3 --data` equals a fresh import; without `--data` the skirmish AI and parking geometry are absent with a warning listing them.
4. `m6-c-napalm-burn`, `m6-c-horde`, `m6-c-crush`, `m6-c-barracks-heal`, `m6-c-fences` pass; mutations 22, 23, 24 fail.
5. The import ledger prints every unsupported script kind with counts.

Done condition:
```bash
npm run typecheck && npx vitest run packages/formats/tests/scripts packages/importer/tests/rules packages/importer/tests/maps packages/importer/tests/skin packages/packs/tests packages/sim/tests/{fire,crush,horde,propaganda,contain,onCreate,setup} --reporter=json --outputFile=.scratch/c.json \
 && node scripts/assert-test-count.mjs .scratch/c.json 160 \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/{rules,econ,ai,m6}.real.test.ts \
 && npm run scenario -- packages/sim/scenarios/synthetic/m6-c-*.json
```

### WP-D — Vision, victory and the client (≈ 24)

**Provides:** `vision/**`, `victory/**`, `ui/query.ts` additions, `packages/client/**`, `apps/game/**` (7.4); specs `vision`, `shroud`, `victory`, `formats/ui.md` additions.
**Consumes:** P0 snapshot v3 and protocol; C's audio events, veterancy images and colours (placeholders until merged); A's `aiDebug`; B's aircraft poses.
**Order:** vision cells and viewer filter → victory → protocol v3 and shroud renderer → minimap → setup, start and end screens → polish → audio → instancing.

Acceptance criteria:
1. Vision vectors (looker counts, persistence 150, allies, reveal-to-all, under construction, contained, stealth hook on a fixture template); `m6-d-shroud` passes; mutations 25, 26 fail.
2. `m6-d-victory` passes; mutation 27 fails.
3. Client unit tests: protocol v3 round trip with ghosts and the shroud grid (mutation 28), minimap model (mutation 29), control groups and hotkeys (mutation 30), setup choices with AI slots and colours, end-screen stats from an event log; counts asserted.
4. Browser: gate criterion 3 walkthrough on port 7120+ with screenshots and console logs; fps numbers at 1080p and 4K recorded.
5. `curl -sfk -o /dev/null https://<host>:7111/` 200 after `./deploy-dev.sh --restart-only`; the viewer still passes its tests.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim/tests/{vision,victory,ui} packages/client apps/game/tests apps/viewer/tests --reporter=json --outputFile=.scratch/d.json \
 && node scripts/assert-test-count.mjs .scratch/d.json 200 \
 && npm run scenario -- packages/sim/scenarios/synthetic/m6-d-*.json \
 && npx vite build apps/viewer --logLevel error && npx vite build apps/game --logLevel error \
 && curl -sfk -o /dev/null https://<host>:7111/ && curl -sfk -o /dev/null https://<host>:7101/
```

### Phase 2 — integration (orchestrator plus one coder, ≈ 3 days)

Run every zh scenario on the real import; measure and record the two behavioural AI bounds once with a reason; record hashes headless and confirm them in Chrome; record the walkthrough's command log as `zh/m6-d-browser-game.json`; run `determinism-m6` in Chrome; tune instancing and the tick budget against 2.2 with the profile; regenerate the inventory (statuses move to `ported`/`partial`); fidelity layer 3: one side-by-side Normal AI opening in the TheodoryLabs WebAssembly port (first five structures and the first wave's time), filed against decision M6-S1; reconcile `TASKS.md`, `PROJECT_STATUS.md`, `LAST_CHAT.md` after merging and deploying.

### Order and parallelism

```
P0 ──┬─> C part 1 (rules v3, skirmishAi, parking, areas) ─merge─> C part 2 (fire, crush, horde, propaganda, heal, fences) ─┐
     ├─> A rule engine + buildBuilding ─merge─> base building, economy, teams ─merge─> behaviours (A2 overflow) ───────────┤
     ├─> B parking + aircraft exit ─merge─> jet AI, wings, crashes, countermeasures, weapons ─merge─> tick budget ─────────┼─> phase 2: real gate,
     └─> D vision + viewer filter ─merge─> victory, shroud renderer, minimap, screens, polish, audio, instancing ──────────┘   Chrome hashes, walkthrough
```

Merge order: C part 1 first (real plans and geometry), then the first slices of A, B and D, then the rest as they finish. A is the long pole: at A's second merge the orchestrator hands `aiplayer/behaviours/**` and `aiplayer/actions/team*.ts` to whichever coder has finished (expected C). Rollback: each package reverts as one merge; `gen.rules/3` and `gen.map/1` are new outputs with converters; the client changes revert as one merge.

Sizes: P0 3; A ≈ 28 (rule engine 3, conditions 4, player actions 4, player AI 8, teams 5, behaviours and unit states 3.5 [A2 ≈ 5 of these], scenarios and specs 1.5); B ≈ 23 (air 17, weapons 3, tick budget 3); C ≈ 22 (importer 10, ground 12); D ≈ 24 (vision 6.5, victory 1, protocol and shroud renderer 3, minimap 2, screens 3, polish 4, audio 1.5, instancing 3); integration 3 → ≈ 103. M4's §16.2 said 105–130 for a core roster; the AI is larger than its 25 and the module list smaller than its 55–65 because the roster leaves out generals' units and garrisons.

---

## 13. Risks and trade-offs

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| The AI is larger than D1's estimate (scripts are needed for order and timing) | High / medium | Compile the scripts to data and interpret 73 kinds, not EA's script engine; A2 overflow; gate needs about 55 kinds; unsupported kinds are counted and inert |
| AI teams reference units outside the roster and thin out USA's later waves (Paladins, Avengers, Tomahawk artillery teams) | High / medium | Roster filter drops lines EA-style; feel check by solar.io; M6b restores them; the Normal USA AI keeps Rangers, Humvees, Missile Defenders, Crusaders, Comanches, Tomahawks |
| Jets are the heaviest new movement code (wings, runways, 3-D orientation) | Medium / high | Port `JetAIUpdate`, `ParkingPlaceBehavior` and the wings locomotor rather than inventing; bones read once at import; sortie scenarios with exact shot counts |
| Tick time with two AI armies (today 6.7 ms mean, 32 ms p95 for 200 vehicles) | High / high | B owns a measured tick budget with hash-neutral optimisations; the AI works on 2 s and 5 s timers; vision updates only on cell change; numbers in the merge note |
| Shroud leaks or hides too much (targeting, AI hunting through fog) | Medium / medium | One `vision.isVisible` used by targeting, AI and snapshot; vectors per rule; protocol test that hidden ids never leave the worker |
| Script semantics differ subtly (team context, sequential scripts, `builtByPlayer`) | Medium / medium | Port from `ScriptConditions.cpp` / `ScriptActions.cpp` per kind with a vector each; side-by-side opening in the WebAssembly port in phase 2 |
| Audio formats (speech may not be PCM) | Low / low | Copy PCM as is; convert or report anything else; the gate's audio is a polish item |
| Hash churn | High / low | One planned re-record in P0; controller hash separate; outcome checks are the real tests |
| Client instancing changes how units look | Medium / medium | Instancing last, behind a flag, viewer Compare mode screenshots before and after |

**Alternatives considered**
- *Hand-written native AI policy* (build orders and wave timers as engine code or tuned tables) vs *player AI ported plus scripts compiled to data* (recommended): the first is about 10 days cheaper but loses EA's build-order shape and timing, and writing Zero Hour template names or values into engine code breaks principle 2; tuning it toward the original would cost the saving back.
- *Port EA's full script engine and run `SkirmishScripts.scb` as is* (D1's 45–60 option): faithful, but most of its ≈ 330 kinds serve campaigns and map scripting, a non-goal.
- *AI outside the sim (client-side bot)* vs *controller inside the sim* (chosen, M4 §16.3): only the second replays and hashes.
- *AI commands one tick late* (enqueue for the next tick) vs *same tick, applied first* (chosen): same-tick matches EA's script-before-commands order and keeps AI latency at zero.
- *Shroud on the 10-unit terrain grid* vs *EA's 40-unit partition cells* (chosen): EA's logic uses partition cells; the renderer smooths with bilinear filtering.
- *Send everything and hide on the client* vs *filter in the worker* (chosen): fairness and smaller snapshots.
- *Full roster in M6* vs *core roster with a data filter* (D7, chosen): M6b removes the filter.

---

## 14. Decisions

### For the orchestrator (recommendations)

| # | Question | Recommendation |
|---|---|---|
| M6-D1 | Controllers run in step 0 and their commands apply first in step 1 of the same tick, logged with `source: 'ai'`; controller state hashed separately | **Accept** |
| M6-D2 | Everything an AI does is a command, including EA's money cheat and dozer teleport (`ai.giveMoney`, `ai.teleport`) | **Accept** |
| M6-D3 | `gen.rules/3` (skirmish AI kind, M6 configs, parking geometry, stealth configs mapped now), `gen.map/1` (areas), `gen.scenario/2` | **Accept** |
| M6-D4 | Core roster as a committed id list and a sim roster filter shared by the control bar and the AI | **Accept** |
| M6-D5 | Snapshot v3 per viewing player; hidden enemies never posted; fogged structures as ghosts | **Accept** |
| M6-D6 | Audio in M6 at a minimal level (acknowledgements, weapons, deaths, EVA; WAV copied as is; no music) | **Accept** (≈ 2.5 days with the importer step; large feel gain) |
| M6-D7 | `?autopilot=<difficulty>` puts a controller on the human slot, for QA and for finishing the walkthrough game | **Accept** (QA only; off by default) |
| M6-D8 | Fences become sim obstacles; trees stay scenery (EA does not path around them) | **Accept** |
| M6-D9 | Shrouded-to-human placement check as EA (human players only) | **Accept** |
| M6-D10 | One planned hash re-record in P0 | **Accept** |

### For solar.io (defaults taken so the build can continue; each reversible)

| # | Question | Default |
|---|---|---|
| M6-S1 | The `AIData` build lists only say where buildings go; the build order, team rules and wave timing are in `SkirmishScripts.scb`. Native AI that reads those scripts as data (≈ 28 days, EA's build shape and timing), or a hand-written native policy (≈ 18, our own feel)? | **Read the scripts as data.** It stays a native AI (no general script engine) and keeps D1's intent |
| M6-S2 | The core roster in section 4 (no Paladin, Pathfinder, Stealth Fighter, Nuke Cannon: they need general promotions; no garrisons, drones, stealth units or superweapons) | **As listed**; any unit can be added if its module types are ported first |

---

## 15. Not in M6 (stated so the gate is honest)

Unported and reported when spawned, or filtered out by the roster: general promotions, science purchase and every special power (`power.*`, `specialAbility`, `onCreate.specialPower`, `death.powerCompletion`, the AI's `SKIRMISH_FIRE_SPECIAL_POWER_AT_MOST_COST` and skill sets), superweapons, `battlePlan`, `spyVision`, garrisons (`container.garrison`) and their AI scripts, tech buildings and civilian capture, stealth units and `stealthDetector`, mines (`generateMinefield`, `minefield`), drones (`slaved`), `ai.deliverPayload`, `pointDefenseLaser`, `ai.deployStyle`, `ai.assaultTransport`, hackers and Black Lotus, ECM jamming, poison and cleanup, pilot ejection, structure collapse and topple, bridges and roads (M3b), debris, particle systems and FX, music, the original `.wnd` menus, alliances in setup, map scripting.

---

## 16. M6b sketch — full USA and China roster (≈ 120–140 agent-days [est])

| Order | Item | Size | Notes |
|---|---|---|---|
| 1 | Sciences and promotions: purchase with rank points, `PurchaseScienceCommandSetRank1/3/8` command sets, promotion UI, `upgrade.grantScience` effects; science-gated units (Paladin, Pathfinder, Stealth Fighter, Nuke Cannon) | ≈ 5 | M5 has rank and skill points; factions carry the command-set names |
| 2 | Special power framework: `SpecialPowerModule` timers shared per player, `power.ability`, `power.spawn`, `onCreate.specialPower`, `death.powerCompletion`, targeting UI and shortcut bar | ≈ 8 | then each power below |
| 3 | `specialAbility` XL (capture, TNT, laser-guided missiles, Black Lotus hacks, Helix napalm), `commandButtonHunt` L | ≈ 7 | AI uses `TEAM_HUNT_WITH_COMMAND_BUTTON` |
| 4 | Airborne powers: `ai.deliverPayload` XL (A-10, carpet bomb, paradrop, supply drop zone cargo plane, leaflet drop), `container.parachute` L, `spectreGunship` XL + deployment M, `leafletDrop` L | ≈ 16 | |
| 5 | Superweapons: `particleUplinkCannon` XL, `neutronMissile` L + `slowDeath.neutronMissile` L + `missileLauncherBuilding` M + `neutronBlast` M, `emp` L | ≈ 13 | |
| 6 | Stealth: `stealth` XL, `stealthDetector` L, `dynamicShroudClearingRange` M; disguise later with GLA | ≈ 8 | the vision hook exists from M6 |
| 7 | Garrisons and civilians: `container.garrison` XL, AI garrison scripts, civilian buildings, `techBuilding` M, oil derrick `autoDeposit` M, `structureCollapse` L, `structureTopple` L, `bunkerBuster` M | ≈ 15 | S4 items |
| 8 | Strategy Center: `battlePlan` XL, `spyVision` M + `power.spyVision` M; China `container.internetHack` S + `ai.hackInternet` L, `power.cashHack` M | ≈ 11 | |
| 9 | Remaining units: drones (`slaved` L, drone upgrades), `pointDefenseLaser` L (Paladin, Avenger), `ai.deployStyle` L (Sentry Drone, Nuke Cannon), `ai.assaultTransport` L (Troop Crawler), ECM (`fireWeapon.periodic` exists, jamming), Microwave, Inferno, Dragon (`firestormDynamicGeometryInfo` M), Medic and Biohazard (`cleanupHazard` M, `power.cleanupArea` S, `poisoned` M), pilots (`death.ejectPilot` M, `pilotFindVehicle` M), `stickyBomb` M, `projectileStream` M, `smartBombTargetHoming` M | ≈ 25 | |
| 10 | Mines: `generateMinefield` L, `minefield` L, EMP mines, dozer mine clearing | ≈ 5 | |
| 11 | AI completion: skill sets, special power use (most-cost targeting `AISkirmishPlayer::computeSuperweaponTarget`), tech capture, garrison and base-expansion scripts, the remaining unsupported kinds | ≈ 8 | ledger shows what is left |
| 12 | Bridges and roads (M3b) where maps need them (21 of 64 have bridges) | ≈ 8 | outside the roster but needed for map choice |

The inventory's unported USA+China module types outside the M6 list sum to ≈ 86.5 days (computed from the WP-C inventory); the rest is framework, UI and AI.

---

## 17. Architecture verdict

**Safe to start with caveats.** The AI's data sources (build lists, side info, 219 USA+China team templates, 639 scripts with 27 condition and 46 action kinds, wave timing) are verified in the install and EA source; victory, shroud persistence, parking geometry and the module data the roster needs are verified; the contracts in section 6 are concrete and the four packages own disjoint files with merge-early slices. Caveats: phase 0 step 0 must confirm the M5 integration landed; M6-S1 should be seen by solar.io but does not block (it changes only A's internals if reversed); tick time is already over target for 200 units and must be measured and tackled in B, not assumed; the two AI-vs-AI outcome bounds are behavioural and are recorded once in integration with a reason, while every timing, count and placement check is derived from the data.
