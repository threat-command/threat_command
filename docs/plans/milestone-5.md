# Milestone 5 — Economy and base building: implementation plan

Oct 19, 2026 · systems-architect-planner · for repo commit `c58f866` plus the M4 integration merge in flight

**Gate (architecture doc):** dozers build, supply trucks and Chinooks harvest, factories produce, power works. Each is proven by conformance scenarios (headless and in the browser, same hashes) and by an Agent Brave walkthrough of a sandbox skirmish on a stock map.

**How claims are marked.** **[verified]** = checked in EA's GPL source under `.ref/CnC_Generals_Zero_Hour/GeneralsMD/Code/GameEngine` (file and line given) or in solar.io's install through a fresh `threat-command import --profile stock --only rules` into the scratchpad (`packs/zh-rules`, 1.4 s, 0 unaccounted, 0 unresolved), raw INI read through the importer's VFS, W3D pivots read with `@threat-command/formats`, and the M3 maps pack at `/private/tmp/gen-packs-int/zh-maps`. **[unverified]** = an estimate or assumption the coder must confirm before relying on it.

**Work in flight, not planned over.** The M4 integration coder is wiring WP-A's AI, WP-B's movement and pathfinding and WP-C's combat into `packages/sim/src/scenario/assembly.ts` and `apps/game/src/sim/simHost.ts`, reconciling gameData and units conversions (worktree `threat_command-agent-a0d43b5a834381989`, currently editing `combat/*`, `content/gameData.ts`, `contracts.ts` additively). This plan assumes that merge lands first. Phase 0 step 0 checks it and picks up what it leaves.

---

## 1. Summary

Milestone 5 turns the M4 sim (units that move, path and fight) into a base-building economy, and the M4 game client into a sandbox skirmish on a stock map.

1. **Player economy** in the sim: money (integer), energy produced and consumed from completed objects, brown-out, radar count, owned player upgrades, upgrades in production, sciences, rank and skill points. Rank comes from `Rank.ini` and crates from `CrateData`, both imported in a ruleset schema bump, `gen.rules/2`, with a `migrate-rules` converter (decision D2 of M4).
2. **Commands** `build`, `train`, `upgrade`, `sell`, `setRally`, `cancel` (plus `cancelBuild`, `resumeBuild`, `repair`, `dock`, `enter`, `evacuate`, `exit`, `toggleOvercharge` that the gate needs). The sim checks them exactly as EA's logic does, including command-set membership, and the same check drives the control bar, so the client never decides what is legal. The command log stays a valid scenario.
3. **OCL runtime**: object creation lists become native data (create object, fire weapon, apply random force, attack) and real spawns for `death.spawn`, `upgrade.spawn`, slow-death phases and the one-shot `spawn` that gives each supply center its free Chinook or truck. Debris nuggets are presentation and go to the skin.
4. **Production**: queues of up to 9 entries with money withdrawn at queue time, build time by EA's float formula including the low-power penalty, door animations, the three exits (default, queue with exit delay and burst, supply center) and rally points.
5. **Construction**: placement legality ported from `BuildAssistant` (map edge, flatness, footprint overlap, supply border, clear path), footprints as pathfinder obstacles with zone recompute and re-pathing, under-construction state, build progress and health growth per tick, sell, cancel, repair.
6. **Dozer AI**: build, resume, repair and bored-idle, from `DozerAIUpdate`.
7. **Supply**: the resource-gathering manager, warehouse and center docks with EA's approach-queue model, the supply-truck state machine and the Chinook on top of it, map-placed supply docks and piles. Dock geometry lives in model bones in EA, so the importer reads the bones and writes them into the ruleset.
8. **Power**: power plants, control rods, overcharge, the brown-out effects (radar off, `powered` objects disabled, production slowed), radar from upgrades.
9. **Upgrades**: the upgrade mux and 15 USA+China upgrade types, plus `onCreate.grantUpgrade` and `death.removeUpgrade`.
10. **Containers**: transport, Overlord and Helix contain, enter, exit, evacuate.
11. **Crates, auto-heal, base regeneration, repair dock**, on a new collide pass.
12. **Client**: a shared `@threat-command/client` package extracted from the viewer and game (M4 D8), cameos and labels imported into the skin, a control bar, queue display, money and power readout, placement ghost, rally flag, and a skirmish setup that starts a sandbox on any stock skirmish map.
13. **Gate scenarios** with expectations computed from the data, and layer-1 data tests for every new number against an independent INI oracle.
14. **Work split:** phase 0 (contracts, schema v2 types, kernel hooks, minimal real economy, scenario v1), then four coders on disjoint files: **A** economy, commands, production, upgrades, power; **B** construction, dozer, docks and supply; **C** importer v2 first, then OCL, containers, crates and healing; **D** client and skirmish setup. Then an integration pass that runs the real-data gate in Node and Chrome.

Size ≈ 89 agent-days in M2 units (M4's plan said 65–70; the extra ≈ 20 are items this plan found the old list missed: dock bones, the collide pass, disabled flags, cameo and string import, skirmish setup, the one-shot spawn, granted upgrades, overcharge, find-position, AI behaviour hooks and the econ oracle). M4's 61 planned days went from phase-0 merge to the last package merge in about 80 minutes of wall clock (git log 06:30–07:47 on 2026-10-19, integration still running), so the sizes are relative weights for balancing, not durations.

---

## 2. Context and requirements

### 2.1 User journeys

1. **Sandbox skirmish.** solar.io opens `https://<host>:7111/?dev-data=1`, picks Tournament Desert, USA, start 1, opponent "inert China base". His command center and dozer appear at the start waypoint with $10,000. He builds a power plant, barracks, supply center (its free Chinook starts harvesting the nearest supply dock and the money ticks up), a war factory with a rally point, trains Crusaders, buys Composite Armor, builds a Patriot battery past his power and watches it and the radar go dark until a second power plant finishes.
2. **China.** Same with China: the free supply truck shuttles between dock and center, Red Guards come out of the barracks in pairs, the Overlord gets a Gattling cannon rider.
3. **Fidelity check.** `npm run scenario -- packages/sim/scenarios/zh/m5` passes on solar.io's install and prints each expectation with its measured value; the same files in Chrome (`?scenario=zh.m5-...`) give the same hashes.
4. **See why.** Debug overlays show footprints and obstacle cells, dock approach slots, truck state, rally points and the reason a build was refused.

### 2.2 Non-functional requirements

| Area | Requirement |
|---|---|
| Determinism | As M4: same content, seed and command log give the same per-tick hash in Node and Chrome. Money and energy are integers. Every EA `Real` computation that decides a frame count (build time, construction and sell percent, power penalty) uses `Math.fround` per operation so frame counts match EA's float32 [x87 precision mode unverified; reference-port check in integration]. |
| Purity | `@threat-command/sim/src` stays pure (behavioural purity test runs every new synthetic scenario). |
| Performance | One tick ≤ 4 ms with 2 bases, 6 harvesters, 60 units on Tournament Desert on crichton (measured with `--profile`, not CI-gated) [target unverified]. Placement-legality queries from the client answer within one animation frame. Collide pass checks only moved, non-immobile objects (EA's dirty list). |
| Fidelity | Exact where the data fixes it (money per trip, box intervals, build frames, refunds, heal rates); tolerances only where movement decides the timing. Scenario expectations come from the data, never from a sim run. |
| Longevity | One spec page with vectors per new component (`docs/components/`), `gen.rules/2` and `gen.scenario/1` documented with converters, no new dependencies. |
| Observability | Rejected commands carry a reason code the UI shows; unported components on spawned objects are reported once; the scenario runner prints money, energy and dock events on failure. |

### 2.3 Constraints and assumptions

- Principle 2 holds: no Zero Hour name in the sim. EA hard-codes four names M5 touches (`Upgrade_AmericaSupplyLines` in `ChinookAIUpdate.cpp:1671`, `Upgrade_GLAWorkerShoes` in `WorkerAIUpdate.cpp:1403`, `Upgrade_ChinaEMPMines` in `GenerateMinefieldBehavior.cpp:469`, `GenericDebris` in `ObjectCreationList.cpp:1317`) [verified]; the importer turns each into a native config field. `Upgrade_AmericaChemicalSuits` in `ArmorUpgrade.cpp:101` only sets a terrain decal, so it is skin [verified].
- No EA data committed; scenarios carry ids and hand-typed numbers (M2/M4 practice).
- M4 integration has merged (`EngineParts` with real components, M4 scenarios green with real parts, golden hashes recorded). Phase 0 step 0 verifies.
- The M3 maps pack (`zh-maps`, 64 official skirmish maps) and `map/m3Adapter.ts` (WP-B, M4) exist [verified].
- Dev only: game and viewer run on crichton (launchd), no prod deploy, no auth, no secrets, no LLM (M4 D12 stands).

---

## 3. Verified facts the design rests on

### 3.1 Money, energy, brown-out [verified]

| Fact | Source |
|---|---|
| Energy supply ratio = production / consumption; when consumption is 0 it returns production itself (so 0 / 0 is ratio 0) | `Energy.cpp:83–96` |
| Sufficient power = production ≥ consumption | `Energy.cpp:99–107` |
| Every production or consumption change calls `Player::onPowerBrownOutChange(!sufficient)`, which disables or re-enables radar and sets or clears `DISABLED_UNDERPOWERED` on every owned object with kind `powered` | `Energy.cpp:265–282`, `Player.cpp:3250–3272` |
| An object adds its template energy when it joins the player and is not under construction, or when construction completes; a disabled producer does not count | `Player.cpp:1060–1070`, `:1685`, `Object.cpp:3794–3806` |
| Control rods add the template's `energy.bonus` (`addPowerBonus`); overcharge uses the same call | `PowerPlantUpgrade.cpp:101–176`, `OverchargeBehavior.cpp:229–326` |
| `powered` USA/China objects: Patriot (−3), Gattling cannon (−3), Particle cannon (−10), Nuke launcher (−10), Speaker tower (−1). Producers: USA plant 5 (+5 bonus), China plant 10 (+5 bonus). Consumers −1: war factories, supply centers, airfields; −2 strategy and propaganda centers; −4 supply drop zone | stock ruleset |
| Radar: `hasRadar` = radar count > 0 and not disabled (a disable-proof radar ignores brown-out). `RadarUpgrade` adds the count; `RadarUpdate` only animates the dish | `Player.cpp:3164–3245`, `RadarUpgrade.cpp`, `RadarUpdate.cpp` |
| USA command center grants `Upgrade_AmericaRadar` on creation (`GrantUpgradeCreate`, exempt while under construction); China buys `Upgrade_ChinaRadar` (object upgrade, $500, 20 s) | stock ruleset |
| Supply box value = `ValuePerSupplyBox` 75 (no modifiers in code) | `Player.cpp:1959`, `GameData.ini` |

### 3.2 Production [verified, `ProductionUpdate.cpp`, `ThingTemplate.cpp:1532–1598`]

- Queue default 9 entries (`MaxQueueEntries`), disabled types processed default `held` (`:100–111`).
- Money is withdrawn when an entry is queued and refunded on cancel (`:306`, `:366`, `:430`, `:482`).
- Each update while the front entry is not complete: `framesUnderConstruction++`; percent = frames / `calcTimeToBuild(player)` × 100, recomputed every frame, so a power change mid-build changes the remaining time (`:711–726`).
- `calcTimeToBuild`: `Int t = buildTime × 30` (float, truncated); × handicap; × (1 + time change %); then the energy penalty: `ratio = min(supplyRatio, 1)`, `rate = 1 − (1 − ratio) × LowEnergyPenaltyModifier`, `rate = max(rate, MinLowEnergyProductionSpeed)`, and if `ratio < 1` `rate = min(rate, MaxLowEnergyProductionSpeed)`; `t /= rate`; for `buildCompletion appearsAtRallyPoint` × `MultipleFactory`^(factories − 1). Stock: penalty 1.0, min 0.5, max 0.8, multiple factory 1.0.
- **Quirk:** with no power plant and no consumers (0 / 0), the ratio is 0 and every build takes twice as long. A player with only a command center trains a 5 s dozer in 10 s. This is what the source says; whether the 1.04 binary behaves the same is [unverified] (decision S1).
- Completion of a unit: reserve an exit door; with door animations, wait until the door is open (`DoorOpeningTime`), then create the object, call `exitObjectViaDoor`, run create modules' `onBuildComplete`, repeat for the quantity (`QuantityModifier`, e.g. China barracks Red Guard × 2), then drop the entry (`:726–856`). Upgrades: player type → `player.addUpgrade`, object type → `obj.giveUpgrade` (`:860–905`).
- `ConstructionCompleteDuration` sets the `constructionComplete` model condition for that long (`:600–620`).

### 3.3 Exits and rally [verified, `ProductionExitUpdate/*.cpp`]

- Default exit: create point = `UnitCreatePoint` transformed by the producer, ground height; path = natural rally point (`NaturalRallyPoint` transformed), then the rally point adjusted by the pathfinder if one is set; the unit runs `aiFollowExitProductionPath`.
- Queue exit: same plus `ExitDelay` frames between exits, an initial burst count, airborne creation (inherits the producer's velocity), natural rally snapped, and the natural rally point repeated when no rally point exists (`QueueProductionExitUpdate.cpp:62–150, 175–190`).
- Supply-center exit: the default exit plus the produced harvester starts gathering (`SupplyCenterProductionExitUpdate.cpp`) [details unverified, coder ports].
- Factories also carry `FactoryExitWidth` (object field) that `BuildAssistant` keeps clear in front of the factory (`BuildAssistant.cpp:846–870`).

### 3.4 Construction, sell, repair [verified]

| Fact | Source |
|---|---|
| Dozer `construct`: legality with terrain restrictions, clear path, no overlap, shroud revealed (human players only); new object with status `underConstruction`; money withdrawn; terrain flattened; obstacle added to the pathfinder; construction 0 %; health set to 1; condition `awaitingConstruction` | `DozerAIUpdate.cpp:1660–1735` |
| Each frame the dozer is at its action point: `+100 / framesToBuild` percent and `+maxHealth / framesToBuild` health; at ≥ 100: clear `underConstruction`, conditions cleared, percent = −1 (complete), `onStructureConstructionComplete` (power, pathfind footprint re-added), create modules' `onBuildComplete`, `updateUpgradeModules` | `DozerAIUpdate.cpp:534–615` |
| Repair: `maxHealth × RepairHealthPercentPerSecond / 30` per frame, from one benefactor at a time (stock dozers 2 %/s) | `DozerAIUpdate.cpp:715–730`, data |
| Dozer action point: a reachable position on the target's bounding sphere toward the dozer (`findGoodBuildOrRepairPosition`); end point 5 cells further out | `DozerAIUpdate.cpp:1964–2023` |
| Legality checks: inside the map less `MinDistFromEdgeOfMapForBuild` 30; height variation over the footprint ≤ `AllowedHeightVariationForBuilding` 10; no restricted terrain (cliff, water); objects in the footprint (removable ones such as trees are cleared, own movable units are moved, enemies or immovables refuse); factory exit lanes kept clear; `cannotBuildNearSupplies` objects at least `SupplyBuildBorder` 20 (×2 on the radius test) from a supply source; clear path from the builder | `BuildAssistant.cpp:496–552, 666–1066`, `GameData.ini` |
| Sell: after 45 frames the construction percent falls by 100 / 90 per frame; at ≤ −50 % the player gets `refund` if non-zero, else cost × `SellPercentage` 50 %, production is cancelled and refunded, the object is destroyed (180 frames in all) | `BuildAssistant.cpp:176–290` |
| Prerequisites: all sciences owned; each prerequisite object group needs one completed (not under construction) object, reskins count as equivalent | `ProductionPrerequisite.cpp:155–192`, `Player.h:473` |
| `canMakeUnit` checks max-simultaneous, that the builder's **command set** has a build button for the template, the production queue, and money — in the logic, not only in the UI | `BuildAssistant.cpp:1243–1352` |
| Map-placed and starting objects run create modules' `onBuildComplete` at load | `GameLogic.cpp:527, 1908` |

### 3.5 Supply [verified]

| Fact | Source |
|---|---|
| Truck AI states: busy (player orders), idle, wanting (boxes > 0 → best center, else best warehouse; dock), regrouping (no target: go to closest cash generator, then command center, then any structure), docking | `SupplyTruckAIUpdate.cpp:398–442, 515–600` |
| Best warehouse: preferred dock (set by a player dock order) if usable, else the lowest centre-3D distance² among warehouses within `SupplyWarehouseScanDistance` (doubled for computer players) that accept the truck (not empty, allied or neutral, clear to approach); best center: preferred, else nearest usable | `ResourceGatheringManager.cpp:110–220` |
| Dock processing: first action after the truck's delay for that dock (`SupplyWarehouseActionDelay` or `SupplyCenterActionDelay`), then one action per delay until `action()` returns false | `AIDock.cpp:571–640` |
| Warehouse action: gives one box per action while the truck has room; the action that finds the truck full ends the dock; when the last box goes and `DeleteWhenEmpty` is set the warehouse is destroyed | `SupplyWarehouseDockUpdate.cpp:83–120`, `SupplyTruckAIUpdate.cpp:156` |
| Center action: unloads every box at once: boxes × 75 + the truck's upgraded boost, deposited to the center's owner; one action | `SupplyCenterDockUpdate.cpp:84–112` |
| Dock geometry: `DockStart`, `DockAction`, `DockEnd` and `DockWaiting01..N` bones of the dock's default model; `NumberApproachPositions −1` = dynamic queue; with no bones the docker docks where it stands (airborne dockers at the dock's position); approach slots are snapped with `findPositionAround` (radius 0–100, reachable) | `DockUpdate.cpp:40–110, 213–276` |
| Bones present: `ABSupplyCT` (USA center, 9 waiting), `ABWarFact`, `NBWarFact` (repair docks, 9), `ZBSupplyWH` (9). Absent: `ZBSupplyDK` (supply dock), `ZBSmalPile`, `NBSupCent` (China center) | W3D pivots of the install |
| Stock values: China truck 4 boxes, center 400 ms, warehouse 1000 ms, scan 700, speed 40; Chinook 8 boxes, 2900 ms, 1200 ms, scan 700, `UpgradedSupplyBoost` 60 when `Upgrade_AmericaSupplyLines` is owned, speed 150 hover plus a taxi locomotor; supply dock 400 boxes, pile small 50 (delete when empty), pile 150, warehouse 400 | stock ruleset, `ChinookAIUpdate.cpp:1668` |
| Each supply center spawns its free harvester with `SpawnBehavior` (`OneShot Yes`, `SpawnNumber 1`, Chinook for USA, truck for China) | stock ruleset |
| Chinook: flight status flying / landing / landed / taking off; commands while landing or taking off are stored; supplying only when nothing is inside | `ChinookAIUpdate.cpp:1006–1018, 1257–1340` |
| Tournament Desert has 4 `SupplyDock`, 12 `SupplyPileSmall`, 2 oil derricks, 4 civilian bunkers among 580 objects (most trees, bushes, ambient sound markers); 2 start positions | `zh-maps` pack |

### 3.6 Upgrades [verified, `UpgradeModule.cpp`, `Object.cpp:2434–2462`]

- Upgrade mux: `triggeredBy`, `conflictsWith`, `requiresAllTriggers`, `removesUpgrades`; it fires once when the object's mask (player completed upgrades ∪ object upgrades) satisfies it and nothing conflicts; removals run before the effect.
- `updateUpgradeModules` runs on creation, on construction complete, on player upgrade completion for all the player's objects, and never while under construction.
- Types reachable for USA+China (inventory): `armorSet`, `weaponSet`, `commandSet`, `maxHealth`, `locomotorSet`, `experienceScalar`, `weaponBonus`, `spawn`, `modelCondition`, `subObjects`, `unpausePower`, `passengersFire`, `grantScience`, `radar`, `powerPlant` (15).

### 3.7 Commands and command sets [verified]

- Command sets hold up to 18 buttons (UI shows 14) (`ControlBar.h:406`); 472 sets and 820 buttons in stock, already native in `gen.rules/1` (`commandSets`, `commands` with `action`, `object`, `upgrade`, `options`).
- Availability rules (`ControlBarCommand.cpp:1017–1420`): hidden or restricted for missing prerequisites, money, queue full, upgrade already owned or queued, underpowered unless `ignoresUnderpowered`, `needUpgrade`.
- Button actions in stock: `unitBuild` 259, `dozerConstruct` 192, `specialPower` 83, `purchaseScience` 82, `playerUpgrade` 58, `objectUpgrade` 37, `setRallyPoint`, `sell`, `evacuate` 5, `exitContainer` 4, `toggleOvercharge`, cancels.

### 3.8 Rank, crates, healing [verified]

- `Rank.ini`: 5 ranks, skill points needed 0, 800, 1,500, 2,500, 5,000; science purchase points 1, 1, 1, 1, 3; each grants `SCIENCE_RankN`.
- Skill points per kill = victim's `SkillPointValue` for its veterancy level, or its experience value when unset (no stock object sets it); none for killing objects under construction or your own; capped at the last rank (`Player.cpp:2469–2506`, `ThingTemplate.cpp:83, 1392`, `Object.cpp:2940–2955`).
- `CrateData`: `CreationChance`, `VeterancyLevel`, `KilledByType`, `KillerScience`, `OwnedByMaker`, weighted `CrateObject` list (`CrateSystem.cpp`); crate pickup rules (`CrateCollide.cpp:151–192`): not neutral, has AI (or building pickup), kind filters, not dead, crate on the ground, optional forbid-owner, human-only and pickup science.
- Collisions are dispatched in the partition update for moved, non-immobile objects against overlapping geometry, both ways (`PartitionManager.cpp:2470–2520, 2721+`).
- Base regeneration: every 3 frames `3 × maxHealth × 0.003 / 30` until full, starting `BaseRegenDelay` 3,000 ms after the last non-healing damage, not while under construction (`BaseRenerateUpdate.cpp`, EA's spelling; `GameData.ini` `0.3%`).
- Disabled updates: an update runs if the object has no disabled flags or the flags intersect the module's processable set; default none; AI `held`; physics, slow death, OCL update all; base regeneration `underpowered` (`GameLogic.cpp:3702`, `UpdateModule.h:178`, module headers).

### 3.9 Skirmish start [verified, `GameLogic.cpp:548–610`]

Start building at waypoint `Player_N_Start` (ground height), then starting units around `Player_N_Rally` or 0.5 bounding radius south of the building, each by `findPositionAround` within 0.7–1.3 × the building's bounding sphere radius. Factions: USA starts `AmericaCommandCenter` + `AmericaVehicleDozer`, China likewise; start money comes from the game setup (`DefaultStartingCash` 10,000; faction `startMoney` is 0).

### 3.10 Cameos and labels [verified]

- Objects, upgrades and commands carry `ButtonImage` and `SelectPortrait` names; they sit in `zh-skin/unmapped.json` today.
- Names resolve through `Data/INI/MappedImages/**` (from `INIZH.big.stock.bak`): `MappedImage <name>` with `Texture`, `TextureWidth/Height`, `Coords Left Top Right Bottom`, `Status NONE | ROTATED_90_CLOCKWISE`. Cameo atlases are `SAUserInterface512_001..005.tga` (and SN/SU/SS sets); 001–003 exist in `Textures.big` and in `EnglishZH.big` under `Data/English/Art/Textures/`, 004–005 only in `EnglishZH.big`. The localized path must win [precedence unverified].
- Command labels are CSF keys (`TextLabel`); `@threat-command/formats` has `parseCsf`.
- The control bar `.wnd` comes from `WindowZH.big`, which solar.io's hotkey mod changed (stock is `WindowZH.big.bak`). This plan does not import `.wnd` (decision S2), so the mod does not matter in M5.

### 3.11 The M4 code M5 extends [verified]

- `World` has one `money` placeholder, upgrade set and kill counters per player (`core/players.ts`), no disabled flags, no collide pass, `wake` only to next tick, closed `StateName` union in `ai/machine.ts`, default command handlers per type and `debug.setUpgrade` unhandled (`core/world.ts:283–309`).
- Combat classes already expose `setWeaponSetCondition`, `setBonusCondition` (`combat/weaponSet.ts:109–119`) and armour-set flags (`combat/body.ts:113`), but the contract slots do not.
- `map/m3Adapter.ts` builds `MapSource` placements and `player1Start…` waypoints from a stock map; nothing spawns placements yet.
- The rules phase does not read W3D today; reading about 15 dock models adds well under a second [unverified timing].

---

## 4. Architecture overview

### 4.1 Data flow

```
install (.big, read only)
  │ @threat-command/importer  rules phase  → zh-rules gen.rules/2 (+ crates kind, gameData.ranks, OCL steps, dock geometry from bones)
  │                skin phase   → zh-skin (+ ui/images.json, ui/atlas/*.png, ui/cameos.json, strings/en.json)
  │                maps phase   → zh-maps (unchanged)
  ▼
SimContent (compileContent v2) ──► World ◄── commands (player clicks, scenario log, M6 AI)
                                     │  step(): commands → updates (disabled-aware) → paths → partition + collide
                                     │          → destroy list → delayed damage → build assistant (sell list)
                                     ├─► snapshot (objects + construction % + player block) ─┐
                                     ├─► events (money, production, construction, docks …)   ├─► sim worker ─► main thread
                                     └─► ui queries: commandButtons, queues, placement check ┘     @threat-command/client + apps/game UI
```

Threads as in M4: main (Babylon, DOM control bar), import worker (rules, units, maps, cameos), sim worker (fixed step, answers UI queries after each step).

### 4.2 File layout and owners (P0 creates every new file as a stub; owners fill them)

```
packages/packs/src/
  rules.ts                P0 (v2 types) → C      gen.rules/2: object natives, crates kind, gameData economy + ranks, OCL steps, dock geometry
  simComponents.ts        P0 (types, descriptors for every M5 component) → C
  simConditions.ts        P0                     + DISABLED_NAMES (13, EA order)
  simScenario.ts          P0                     gen.scenario/1
  ui.ts, validateUi.ts    D                      skin ui images / cameos / strings schemas
  validateRules.ts        C                      v2 validators; schemas regenerated
packages/importer/src/
  rules/**                C                      component mappers for every M5 type, object natives, crates, ranks, OCL steps,
                                                 dock geometry (rules/map/dockGeometry.ts reads W3D through @threat-command/formats),
                                                 migrate 1→2, moduleMap statuses
  skin/ui/**              D                      mapped images, cameo bindings, atlas PNGs, CSF strings for labels
  pipeline/importPacks.ts D                      calls the skin ui step (one hook)
packages/importer/tests/realdata/econ.real.test.ts, oracle/econOracle.ts   C
packages/sim/src/
  contracts.ts            P0, orchestrator-owned afterwards
  core/{world,players,status,commands,sim}.ts   P0 (kernel hooks), orchestrator-owned afterwards
  ai/{machine,basic}.ts   P0 (behaviour hook only)
  snapshot/*              P0 (layout v2)
  content/*               P0 (compile v2 fields)
  spatial/partition.ts    P0 (collide pass)
  scenario/*              P0 (v1 format, commands, checks, skirmish block)
  parts/{index,a,b,c,d}.ts   P0 creates; each WP fills its own file; index is orchestrator-owned
  player/                 P0 minimal real → A    economy (money, energy, brown-out), sciences, rank, radar, upgrades owned
  commands/               A                      handlers, availability, prerequisites, command-set resolution
  production/             A                      queue, doors, exits/{default,queue,supplyCenter}, rally
  upgrades/               A                      mux and the 15 types, grantUpgrade (onCreate), removeUpgrade (death)
  power/                  A                      powerPlant, powerPlantUpgrade, overcharge, radar, radarUpgrade
  ui/query.ts             P0 stub → A            commandButtons, queues, inspect (pure, used by the client)
  construction/           B                      placement legality, footprint, structure state, build assistant (sell list), cancel
  ai/dozer/               B                      dozer machine and tasks
  ai/dock/                B                      dock approach/enter/process/exit behaviours (shared by trucks and repair)
  dock/                   B                      dock base, supplyCenter, supplyWarehouse, repair
  supply/                 B                      resource manager, supplyTruck, chinook, onCreate supplyCenter / supplyWarehouse
  spatial/findPosition.ts P0 stub → B            EA findPositionAround
  path/**                 B (as in M4)           footprint obstacles, zone recompute, path invalidation
  ocl/                    P0 stub → C            runtime, death.spawn, slow-death phase hook, spawn (one-shot)
  contain/                C                      open contain core, transport, overlord, helix; ai/contain behaviours (enter, exit)
  crates/                 C                      dropCrate, crate collide (money, veterancy, unit)
  heal/                   C                      autoHeal, baseRegenerate
  setup/                  P0 stub → D            mapObjects (spawn placements), skirmish (start buildings and units)
  tests/{player,commands,production,upgrades,power,ui}            A
  tests/{construction,dozer,dock,supply,findPosition} + tests/path additions   B
  tests/{ocl,contain,crates,heal}                                 C
  tests/setup                                                     D
  tests/fixtures/base.ts  P0; each WP adds templates in tests/fixtures/base{A,B,C,D}.ts
  scenarios/synthetic/m5-{a,b,c,d}-*.json, scenarios/zh/m5-{a,b,c,d}-*.json   owner by prefix
packages/client/**        D                      extracted from apps/viewer (git mv) plus game helpers
apps/viewer/**            D                      import paths only; behaviour unchanged
apps/game/**              D                      control bar, HUD, placement, skirmish setup, protocol v2
docs/components/*.md      owner of each component; docs/formats/{ruleset.md v2: C, scenario.md v1: P0, ui.md: D}
docs/plans/milestone-5.md orchestrator (this plan), docs/decisions.md orchestrator
```

No file has two owners. `contracts.ts`, `core/*`, `parts/index.ts` and `scenario/*` change after phase 0 only through the orchestrator, with a merge note.

---

## 5. Phase-0 contracts (what every package codes against)

### 5.1 Objects, components, scheduling

```ts
// contracts.ts additions (P0). Names are engine names.
export type DisabledType = 'default' | 'hacked' | 'emp' | 'held' | 'paralyzed' | 'unmanned' | 'underpowered'
  | 'freefall' | 'awestruck' | 'brainwashed' | 'subdued' | 'scriptDisabled' | 'scriptUnderpowered';   // EA DisabledTypes.cpp order
export const CONSTRUCTION_COMPLETE = -1;                                                      // BuildAssistant.h:49

interface SimObject {                       // additions
  readonly disabled: BitWords;              // DISABLED_WORDS = 1
  constructionPercent: number;              // CONSTRUCTION_COMPLETE for finished objects; 0..100 building; < 0 selling
  producer: ObjectId | null;                // factory or dozer that made it
  builder: ObjectId | null;                 // dozer currently building it
  containedBy: ObjectId | null;
  readonly upgrades: Set<string>;           // object upgrades owned (hashed sorted)
  commandSet: string | null;                // current command set id (template default; upgrade.commandSet overrides)
}
interface ComponentFactory {                // addition
  /** Disabled types under which `update` still runs (EA getDisabledTypesToProcess). Default: none. */
  readonly disabledTypesToProcess?: readonly DisabledType[] | 'all';
}
interface Component {                       // additions (all optional hooks, module order)
  onBuildComplete?(ctx: Ctx): void;                         // create modules, after construction or at load
  onCollide?(ctx: Ctx, other: SimObject): void;              // collide pass
  onDisabledEdge?(ctx: Ctx, becomingDisabled: boolean): void;
  onContained?(ctx: Ctx, container: ObjectId | null): void;  // null = left the container
  onSold?(ctx: Ctx): void;
  /** Present on upgrade modules: the world's updateUpgradeModules drives it. */
  readonly upgrade?: UpgradeModuleHandle;
}
interface UpgradeModuleHandle {
  readonly triggeredBy: readonly string[]; readonly conflictsWith: readonly string[];
  readonly requiresAll: boolean; readonly removes: readonly string[];
  executed: boolean;
  apply(ctx: Ctx): void;                     // upgradeImplementation
  reset?(ctx: Ctx): void;                    // when a trigger upgrade is removed (UpgradeMux::resetUpgrade)
}
interface World {                           // additions
  /** Wakes the component `ticks` from now (>= 1); `wake` stays "next tick". */
  wakeIn(obj: SimObject, component: Component, ticks: number): void;
  setDisabled(obj: SimObject, type: DisabledType, on: boolean): void;   // calls onDisabledEdge on edges, re-runs power accounting for producers
  updateUpgradeModules(obj: SimObject): void;                          // Object::updateUpgradeModules
  giveObjectUpgrade(obj: SimObject, upgrade: string): void;            // then updateUpgradeModules
  removeObjectUpgrade(obj: SimObject, upgrade: string): void;
  completeConstruction(obj: SimObject, builder: SimObject | null): void;  // shared end of dozer build and instant placement (3.4 row 2)
}
```

Scheduler rule (P0, `core/world.ts`): an update runs when `disabled` is empty or intersects the factory's `disabledTypesToProcess`. M4 factories get EA's values: AI types `['held']`, `physics` and `slowDeath.*` `'all'`, the rest none [AI and physics verified; others from their headers]. Tick order gains step 5b, the build assistant's sell list (EA runs it from `GameLogic::update` [order unverified; spec fixes it after the destroy list]).

Collide pass (P0, `spatial/partition.ts` `step()`): for each object that moved this tick, is not `immobile`, not `noCollisions` and not contained, find objects whose 2D bounding circles overlap, ascending id; call `onCollide` on both sides (first the mover), skipping destroyed ones. Only objects with an `onCollide` component on either side are dispatched, so M4 scenarios are unaffected. Physics response to collisions stays out (M6).

### 5.2 Player state and the economy service

```ts
interface PlayerState {                      // replaces the M4 placeholders
  readonly index: PlayerIndex; readonly faction: string; readonly color: number;
  type: 'human' | 'computer';
  money: number;                             // integer
  energyProduction: number; energyConsumption: number; brownOut: boolean;
  radarCount: number; radarDisableProofCount: number; radarDisabled: boolean;
  readonly upgrades: Set<string>;            // completed player upgrades
  readonly upgradesInProduction: Set<string>;
  readonly sciences: Set<string>;
  rankLevel: number; skillPoints: number; sciencePurchasePoints: number; skillPointsModifier: number;
  kills: number; losses: number;
}
interface Economy {                          // world.services.economy; P0 real minimal, A completes
  canAfford(p: PlayerIndex, amount: number): boolean;
  withdraw(p: PlayerIndex, amount: number, reason: MoneyReason): boolean;   // false (and no change) when short
  deposit(p: PlayerIndex, amount: number, reason: MoneyReason): void;
  supplyRatio(p: PlayerIndex): number;       // EA getEnergySupplyRatio, including the 0/0 = 0 case
  hasRadar(p: PlayerIndex): boolean;
  addRadar(p: PlayerIndex, disableProof: boolean, on: boolean): void;
  addPowerBonus(obj: SimObject, on: boolean): void;
  addPlayerUpgrade(p: PlayerIndex, upgrade: string): void;  // then updateUpgradeModules for every owned object
  addScience(p: PlayerIndex, science: string): void;
  addSkillPoints(p: PlayerIndex, n: number): void;           // rank-ups grant sciences and purchase points
  calcCostToBuild(p: PlayerIndex, template: TemplateDef): number;
  calcTimeToBuild(p: PlayerIndex, template: TemplateDef | UpgradeDef): number;   // frames, float32 per 3.2
  /** Objects joining or leaving a player's energy (create, complete, destroy, disable). Called by the world. */
  objectEnergy(obj: SimObject, joining: boolean): void;
}
type MoneyReason = 'build' | 'train' | 'upgrade' | 'refund' | 'sell' | 'supply' | 'crate' | 'debug';
```

The world calls `objectEnergy` on create (if not under construction), on `completeConstruction`, on destroy and on producer disable edges; every change re-evaluates brown-out and sets or clears `underpowered` on `powered` objects (3.1). P0 writes this minimal economy for real (money, energy, brown-out, upgrade and science sets) so B and C never wait for A. A adds rank, radar, production modifiers and the full `calcTimeToBuild` behind the same interface.

### 5.3 Slots (cross-package calls)

```ts
interface Slots {                            // additions
  production?: ProductionSlot;  exit?: ExitSlot;  dozer?: DozerSlot;  supplyTruck?: SupplyTruckSlot;
  dock?: DockSlot;  contain?: ContainSlot;
}
interface ProductionSlot {                   // A
  queueUnit(template: string, opts?: { quantity?: number }): ProductionResult;
  queueUpgrade(upgrade: string): ProductionResult;
  cancel(entry: number): boolean;            // refunds
  cancelAll(refund: boolean): void;
  entries(): readonly ProductionEntryView[]; // {id, kind, ref, percent, quantity, remaining}
}
type ProductionResult = { ok: true; entry: number } | { ok: false; reason: CommandRejectReason };
interface ExitSlot {                         // A
  reserveDoor(template: TemplateDef): number | null;
  exitObject(obj: SimObject, door: number): void;
  setRally(pos: Vec2 | null): void;
  rally(): Vec2 | null; naturalRally(): Vec2;
}
interface DozerSlot {                        // B
  construct(template: string, pos: Vec2, yaw: number): { ok: true; structure: ObjectId } | { ok: false; reason: CommandRejectReason };
  resume(structure: ObjectId): boolean;  repair(target: ObjectId): boolean;  cancelTask(): void;
  task(): 'none' | 'build' | 'repair';
}
interface SupplyTruckSlot {                  // B
  boxes(): number; maxBoxes(): number;
  gainOneBox(remainingStock: number): boolean; loseOneBox(): boolean;
  actionDelayFor(dock: SimObject): number;   // ticks
  upgradedBoost(): number;                   // money per delivery from owned upgrades (config names the upgrade)
  startGathering(): void;                    // used by the supply-center exit and by spawn
  preferredDock: ObjectId | null;
}
interface DockSlot {                         // B
  readonly kind: 'supplyCenter' | 'supplyWarehouse' | 'repair';
  isClearToApproach(docker: SimObject): boolean;
  reserveApproach(docker: SimObject): { pos: Vec2; index: number } | null;
  advanceApproach(docker: SimObject, index: number): { pos: Vec2; index: number } | null;
  isClearToEnter(docker: SimObject): boolean;
  enterPos(docker: SimObject): Vec3; dockPos(docker: SimObject): Vec3; exitPos(docker: SimObject): Vec3;
  onApproachReached(d: SimObject): void; onEnterReached(d: SimObject): void; onDockReached(d: SimObject): void; onExitReached(d: SimObject): void;
  cancel(docker: SimObject): void;
  action(docker: SimObject): boolean;        // false = done
  boxesStored?(): number;                    // warehouses
}
interface ContainSlot {                      // C
  capacity(): number; used(): number; passengers(): readonly ObjectId[];
  canContain(obj: SimObject): boolean;
  add(obj: SimObject): boolean; remove(obj: SimObject, exitPos?: Vec2): void;
  evacuate(): void; isOverlordStyle(): boolean; hasObjectsWaiting(): boolean;
  passengersAllowedToFire(): boolean;
}
// Extensions of M4 slots (additive):
interface BodySlot { setArmorSetCondition(name: string, on: boolean): void; setMaxHealth(max: number, mode: 'sameCurrent' | 'preserveRatio' | 'addCurrent'): void; changeHealth(delta: number): void }
interface WeaponsSlot { setWeaponSetCondition(name: string, on: boolean): void; setBonusCondition(name: string, on: boolean): void }
interface ExperienceSlot { scalar: number }
interface Locomotion { useSet(name: 'normal' | 'normalUpgraded' | 'taxiing' | string): void }
interface AiSlot {                           // M5 hook for behaviours owned by other packages
  run(behaviour: AiBehaviour, source: 'player' | 'ai'): void;
  isIdle(): boolean; lastCommandSource(): 'player' | 'ai';
  followPath(points: readonly Vec2[], source: 'player' | 'ai'): void;   // aiFollowExitProductionPath
  dock(target: ObjectId, source: 'player' | 'ai'): void;               // runs B's dock behaviour
  enter(target: ObjectId, source: 'player' | 'ai'): void;              // runs C's enter behaviour
}
interface AiBehaviour {                      // a named top-level state run by the M4 machine
  readonly name: string;
  onEnter(env: AiEnv): StateResult; update(env: AiEnv): StateResult; onExit(env: AiEnv): void;
  writeHash(h: HashWriter): void;
}
```

`ai/machine.ts` opens `StateName` to strings and `buildAi` accepts extra behaviours, so `ai.dozer`, `ai.supplyTruck`, `ai.chinook` (B) and the transport AI (C) compose the M4 machine instead of copying it.

### 5.4 Services

```ts
interface Services {                         // additions
  readonly economy: Economy;                       // P0 → A
  readonly ocl: OclRuntime;                        // P0 stub (emits oclRequested) → C
  readonly buildAssistant: BuildAssistant;         // P0 stub → B
  readonly resources: ResourceManager;             // P0 stub → B
}
interface OclRuntime {
  run(ocl: string, ctx: { source: SimObject | null; pos: Vec3; yaw: number; owner: PlayerIndex; target?: ObjectId }): ObjectId[];
}
interface BuildAssistant {
  isLegalToBuild(builder: SimObject | null, template: string, pos: Vec2, yaw: number, flags: BuildCheck[]): LegalBuildCode;
  sell(obj: SimObject): boolean;  cancelConstruction(obj: SimObject): boolean;
  footprint(template: string, pos: Vec2, yaw: number): FootprintCells;
}
type BuildCheck = 'terrain' | 'clearPath' | 'noOverlap' | 'noEnemyOverlap' | 'shroud';
type LegalBuildCode = 'ok' | 'restrictedTerrain' | 'notFlatEnough' | 'objectsInTheWay' | 'noClearPath'
  | 'tooCloseToSupplies' | 'shroud' | 'genericFailure';
interface ResourceManager {
  addWarehouse(o: SimObject): void; removeWarehouse(o: SimObject): void;
  addCenter(p: PlayerIndex, o: SimObject): void; removeCenter(p: PlayerIndex, o: SimObject): void;
  bestWarehouse(truck: SimObject): SimObject | null; bestCenter(truck: SimObject): SimObject | null;
}
export function findPositionAround(world: World, center: Vec3, opts: FindPositionOptions): Vec3 | null;  // B, spatial/findPosition.ts
interface FindPositionOptions { minRadius: number; maxRadius: number; startAngle?: number | 'random';
  pathableFrom?: SimObject; ignore?: ObjectId; surfaces?: readonly Surface[]; noObjectOverlap?: boolean }
// Pathfinder additions (B): addObstacle(obj), removeObstacle(obj) (footprint cells, zones dirty, paths through them invalidated),
// adjustDestination(obj, goal) and snapPosition(obj, pos) (EA names), isObstacleCell(cell).
```

### 5.5 Commands, rejections, events

```ts
type Command = /* M4 commands */
  | { type: 'build'; player; objects: [ObjectId]; template: string; pos: Vec2; yaw: number }        // dozer places a structure
  | { type: 'resumeBuild'; player; objects: ObjectId[]; target: ObjectId }
  | { type: 'repair'; player; objects: ObjectId[]; target: ObjectId }
  | { type: 'train'; player; objects: [ObjectId]; template: string; count?: number }                 // count queues N entries
  | { type: 'upgrade'; player; objects: ObjectId[]; upgrade: string }                                 // researched by the named building
  | { type: 'cancel'; player; objects: [ObjectId]; entry: number }                                    // production entry id
  | { type: 'cancelBuild'; player; objects: ObjectId[] }                                              // structures under construction
  | { type: 'sell'; player; objects: ObjectId[] }
  | { type: 'setRally'; player; objects: ObjectId[]; to: Vec2 | null }
  | { type: 'dock'; player; objects: ObjectId[]; target: ObjectId }
  | { type: 'enter'; player; objects: ObjectId[]; target: ObjectId }
  | { type: 'evacuate'; player; objects: ObjectId[] }
  | { type: 'exit'; player; objects: [ObjectId]; passenger: ObjectId }
  | { type: 'toggleOvercharge'; player; objects: ObjectId[] }
  | { type: 'debug.giveMoney'; player; to: PlayerIndex; amount: number }
  | { type: 'debug.addSkillPoints'; player; to: PlayerIndex; amount: number }
  | { type: 'debug.complete'; player; objects: ObjectId[] };                                          // finish construction now
// debug.setUpgrade now has a handler (object or player upgrade by the upgrade's type).

type CommandRejectReason = /* M4 */ | 'cannotAfford' | 'prerequisites' | 'notInCommandSet' | 'queueFull'
  | 'maxSimultaneous' | 'illegalLocation' | 'alreadyOwned' | 'alreadyQueued' | 'underpowered'
  | 'notBuildable' | 'busy' | 'invalidTarget' | 'full';

type SimEvent = /* M4 */
  | { type: 'moneyChanged'; player; delta: number; balance: number; reason: MoneyReason }
  | { type: 'powerChanged'; player; production: number; consumption: number; brownOut: boolean }
  | { type: 'radarChanged'; player; hasRadar: boolean }
  | { type: 'productionQueued' | 'productionStarted' | 'productionCancelled'; producer; entry: number; ref: string }
  | { type: 'unitProduced'; producer; id: ObjectId; template: string }
  | { type: 'upgradeCompleted'; player; target: ObjectId | null; upgrade: string }
  | { type: 'constructionPlaced'; builder; id: ObjectId; template: string }
  | { type: 'constructionBegan'; builder; id: ObjectId }                 // first frame the dozer builds
  | { type: 'constructionCompleted'; builder: ObjectId | null; id: ObjectId }
  | { type: 'sold' | 'constructionCancelled'; id: ObjectId; refund: number }
  | { type: 'boxGained'; truck; dock; boxes: number; stock: number }
  | { type: 'supplyDelivered'; truck; center; amount: number }
  | { type: 'docked' | 'undocked'; docker; dock }
  | { type: 'contained' | 'released'; container; passenger }
  | { type: 'crateCollected'; crate; by; kind: string }
  | { type: 'rankChanged'; player; level: number }
  | { type: 'scienceGranted'; player; science: string }
  | { type: 'clearedForConstruction'; footprint: { center: Vec2; yaw: number; template: string } };   // client hides trees
```

Every command is ownership-checked as in M4; `build` and `train` then go through `canMakeUnit` (3.4) in the sim.

### 5.6 Content (compiled v2)

`TemplateDef` gains `cost {money, buildTimeSec, refund}`, `buildable`, `prerequisites`, `commandSet`, `energy {production, bonus}`, `buildCompletion` (`appearsAtRallyPoint | placedByPlayer`), `isPrerequisite`, `maxSimultaneousOfType`, `maxSimultaneousLinkKey`, `factoryExitWidth`, `factoryExtraBibWidth`, `transportSlots`, `skillPointValue[4] | null`, `dock?` (geometry, 6.7). `SimContent` gains `upgrades`, `sciences`, `commandSets`, `commands`, `crates`, `ocls`, `factions`. `GameData` gains `valuePerSupplyBox`, `buildSpeed`, `minDistFromEdgeOfMapForBuild`, `supplyBuildBorder`, `allowedHeightVariationForBuilding`, `minLowEnergyProductionSpeed`, `maxLowEnergyProductionSpeed`, `lowEnergyPenaltyModifier`, `multipleFactory`, `refundPercent`, `sellPercentage`, `baseRegenFractionPerSecond` (0.003), `baseRegenDelayTicks` (90), `defaultStartingCash`, `ranks[] {level, skillPointsNeeded, sciencesGranted[], sciencePurchasePointsGranted}`.

### 5.7 Snapshot v2 and UI queries

- Per object: `construction f32` (−1 complete), and flags bits `underpowered`, `contained`, `selectable`. About 75 bytes per object.
- Player block per player (every tick): money, energy production and consumption, brown-out, radar, rank, skill points, purchase points (≈ 32 bytes × players).
- `ui/query.ts` (pure, called by the worker after each step for the current selection): `commandButtons(world, player, ids) → {slot, command, action, state: 'active' | 'restricted' | 'hidden' | 'cantAfford' | 'queued', progress?, count?, hotkeyLabel?}[]`; `queues(world, ids)`; `inspect(world, id)` (health, construction, boxes, passengers, rally); `checkPlacement(world, player, dozer, template, pos, yaw) → LegalBuildCode`. Posted only when changed.

### 5.8 Scenario format `gen.scenario/1` (P0; v0 files stay valid)

- `players[]` gain `money`, `type`, `sciences[]`, `rank`; `objects[]` gain `complete` (default true; false places the object under construction at `constructionPercent`), `upgrades[]`, `boxes`.
- `skirmish` block instead of `objects`: `{map: 'zh.tournament-desert', players: [{id, faction, start}], spawnMapObjects: true}` runs `setup/skirmish.ts` (real maps only, skipped without packs).
- Commands: every type in 5.5; `template`, `upgrade`, `entry`, `count`, `yawDeg`, `passenger` fields; refs may name produced objects with `"as": "<ref>"` on `train` (the n-th unit produced by that command gets `<ref>`, `<ref>2`…).
- New checks: `money {player, min, max, atTick?}`, `player {player, field: energyProduction | energyConsumption | brownOut | radar | rank | skillPoints, is | min | max, atTick?}`, `templateCount {owner, template, complete?, min, max, atTick?}`, `interval {from: {event, where?}, to: {event, where?}, min, max}` (ticks between matching events), `object {ref, field: constructionPercent | boxes | contained | disabled | health, min | max | is, atTick?}`; `event` gains `where {field: value}`.
- Every check kind gets a failing case in `tests/scenario/runner.test.ts` (M4 rule).

---

## 6. Design by area

### 6.1 Player economy (A, `player/*`)

- Money is an integer; `withdraw` refuses when short (EA `Money::withdraw` clamps; callers always check `canAfford` first [unverified clamp semantics]); every change emits `moneyChanged`.
- Energy accounting exactly as 3.1, driven by world hooks; brown-out edges set `underpowered`, emit `powerChanged`, toggle radar.
- Production slowdown: `calcTimeToBuild` per 3.2 with `Math.fround` on every float step. Vectors: 10 s with ratio ≥ 1 → 300; ratio 0 → 600; 5 / 6 → 375 (plain float64 would give 374).
- Rank (5.2): skill points from kills via the `objectDied` path (killer's player, enemy victim, not under construction), modifier ceil, cap at the last rank; rank-ups grant `SCIENCE_RankN` and purchase points; `rankChanged`, `scienceGranted`. Science purchase (spending points) is M6 with special powers.
- Production cost and time change maps exist (empty in stock skirmish; sciences of generals fill them in M6).

### 6.2 Commands and command sets (A, `commands/*`, `ui/query.ts`)

- Command set resolution: `obj.commandSet` (template default, `upgrade.commandSet` override with the alt set when its trigger upgrade is owned).
- Handlers: `train` → `canMakeUnit` (command set has a `unitBuild` for an equivalent template; `canBuild`: buildable flag, prerequisites with under-construction excluded; `maxSimultaneousOfType` counting queued; queue room; money) → `production.queueUnit` once per `count`. `build` → same check with `dozerConstruct` on the dozer's set, then `dozer.construct`. `upgrade` → command set has a `playerUpgrade` / `objectUpgrade` button for it, not owned or queued, money → `production.queueUpgrade`. `sell` → the object's set has `sell`, not under construction → `buildAssistant.sell`. `setRally` → `exit.setRally`. `cancel`, `cancelBuild`, `resumeBuild`, `repair`, `dock`, `enter`, `evacuate`, `exit`, `toggleOvercharge` → owner slots.
- One availability function per button type, shared by handlers and `commandButtons` (so the control bar and the sim never disagree), ported from `ControlBarCommand.cpp:1017–1420` for the M5 actions; special powers, science purchase and the other M6 actions are `hidden`.
- Rejections emit `commandRejected` with the reason (5.5).

### 6.3 OCL runtime (C, `ocl/*`)

- `gen.rules/2` maps object creation lists to `steps[]`: `createObject {objects[], count, disposition[], offset, minHealth, maxHealth, minLifetimeMs, maxLifetimeMs, containInsideSourceObject, inheritsVeterancy, skipIfSignificantlyAirborne, requiresLivePlayer, preserveLayer, invulnerableTimeMs, spreadFormation, …}`, `fireWeapon {weapon}`, `applyRandomForce {…}`, `attack {numberOfShots, weaponSlot, …}`; `deliverPayload` stays in `unmapped` (M6 cargo planes); `createDebris` goes to the skin (decision M5-D3).
- Runtime: dispositions `likeExisting`, `onGroundAligned`, `sendItFlying`, `sendItUp`, `randomForce`, `inheritVelocity`, `floating`, `whirling` via physics `applyForce` [port from `ObjectCreationList.cpp` `GenericObjectCreationNugget::reallyCreate`]; owner from the source unless the nugget says neutral; RNG from the logic stream; events `objectCreated`.
- Callers: `death.spawn` (CreateObjectDie: die filter, `transferPreviousHealth`), slow-death phase OCLs (the M4 slow death emits `oclRequested`; C adds a hook that runs them), `upgrade.spawn` (A calls `services.ocl.run`), crates (C).
- `spawn` one-shot (`SpawnBehavior` with `oneShot`, `spawnNumber`, `spawnTemplate`, free will, no orphan reclaim) runs on `onBuildComplete` and tells a spawned harvester to `startGathering`; the slaved, replace-delay and reclaim modes stay for M6 (drone operator card).

### 6.4 Production (A, `production/*`)

- One `production` component per producer: queue (ids from a per-producer counter, so command logs replay), doors (`numDoorAnimations`, opening, wait-open, closing times as model conditions `door1Opening`… [names from `ProductionUpdate.cpp` `theOpeningFlags`]), construction-complete condition, quantity modifiers, `disabledTypesToProcess` from config.
- Each tick: if the front entry is under way, frames++ and percent from `calcTimeToBuild`; at 100 % reserve a door, wait for the door, create the object (`world.create`, `producer` set), `exit.exitObject`, `onBuildComplete` hooks, `unitProduced`; upgrades complete via economy or `giveObjectUpgrade`.
- Exits: `productionExit.default`, `.queue` (exit delay, burst, airborne creation), `.supplyCenter` (default plus `startGathering`). Exit path → `ai.followPath([natural, adjustedRally])`.
- Rally points are per producer, set by `setRally`, hashed; `autoRallyPoint` kind gives the natural rally as default [unverified meaning; port from `ControlBar` rally handling].
- `cancel` refunds the entry's cost; `cancelAll` on death and on sell (EA `cancelAndRefundAllProduction`) [refund on death unverified].

### 6.5 Construction (B, `construction/*`, `path/*`)

- `isLegalToBuild` ports `BuildAssistant::isLocationLegalToBuild` with its sample walk over the footprint (box or circle footprint from geometry; `iterateFootprint` sample spacing [unverified, port]); removable objects (shrubbery and other `isRemovableForConstruction` kinds) do not block; own movable units are told to move away (M4 `moveOutOfTheWay`); enemies and immovables block. Trees and props are client scenery (6.11), so `clearedForConstruction` tells the client to hide them.
- `construct` (via the dozer slot) creates the object under construction (3.4 row 1) and registers its footprint as an obstacle at once; `addObstacle` marks cells, marks zones dirty, and invalidates queued and current paths crossing them (units re-path; this is the "path patching" M4 deferred, done as invalidate-and-repath, not EA's patch).
- Progress API used by the dozer: `advanceConstruction(obj, builder)` per tick (float32 percent, health growth); `world.completeConstruction` at ≥ 100.
- Sell list in the build assistant (3.4 row 6): `sold` status, model condition `sold` at 0 %, refund, `cancelAll`, destroy; `onSold` hooks (power plants stop counting at sale start [unverified: EA removes energy on destroy]).
- `cancelBuild` on a structure under construction refunds `cost × RefundPercent` 50 % [unverified which global EA uses for `dozerConstructCancel`; port from `DozerAIUpdate`/`ControlBar`].
- Map-placed and pre-placed structures are created complete (`constructionPercent` −1) and run `onBuildComplete` (3.4 last row).

### 6.6 Dozer AI (B, `ai/dozer/*`)

- `ai.dozer` = M4 AI machine plus a dozer controller: tasks build, repair (fortify is GLA, later); pick action position (3.4 row 4) → move → do action (build or repair per tick) → move to end position; one dozer per structure (`builder`); a second dozer told to resume a structure that has a builder is refused.
- Idle: after `BoredTime` (5 s) look for damaged own structures within `BoredRange` (150) and repair them [mine clearing later]; go-home state when idle far from base [port the condition].
- `resumeBuild` on a partially built structure; `repair` on a damaged own structure; the dozer leaves a build when ordered elsewhere and the structure waits (`awaitingConstruction`).

### 6.7 Supply (B, `supply/*`, `dock/*`, `ai/dock/*`)

- Dock geometry is rules data (decision M5-D2): the importer reads `DockStart`, `DockAction`, `DockEnd` and `DockWaiting01..N` from the default-state model of each object with a `dock.*` component, composes the pivot chain in the bind pose, and writes object-local positions into the dock component's config (`geometry: {start, action, end, waiting[]} | null`). A missing bone is `null` (dynamic docking, as EA). Skins can restyle the model without moving the dock.
- Dock base ports `DockUpdate` (approach owners and reached flags, active docker, dynamic approach list), with approach positions snapped by `findPositionAround`; model conditions `dockingBeginning`, `dockingActive`, `dockingEnding` on dock and docker.
- Dock behaviour (`ai/dock`) ports `AIDock.cpp`: approach → wait for clearance → advance → move to enter → move to dock → process (action every `actionDelayFor` ticks) → move to exit → done; aircraft use direct moves.
- `dock.supplyWarehouse`: boxes stored, delete when empty, `boxGained`; `dock.supplyCenter`: unload all, deposit `boxes × valuePerSupplyBox + upgradedBoost`, `supplyDelivered`; `dock.repair`: heals `maxHealth / framesForFullHeal` per action while docked [port `RepairDockUpdate`].
- `onCreate.supplyWarehouse` registers with every player's resource manager on create; `onCreate.supplyCenter` registers with its owner on build complete (3.4 last row covers map objects).
- `ai.supplyTruck`: the five-state machine of 3.5 on top of the M4 AI; player orders put it in busy until it idles; `dock` command sets the preferred dock.
- `ai.chinook`: the truck machine plus flight status, stored commands during take-off and landing, the taxi locomotor on the ground, supplying only when empty (3.5). Combat drop and evacuate-by-rope are M6; plain evacuate lands first (C's contain).
- `findPositionAround` (`spatial/findPosition.ts`) ports `PartitionManager::findPositionAround` and `tryPosition` (rings, alternating angle samples, terrain and object checks, optional path reachability).

### 6.8 Power (A, `power/*`)

- `powerPlant`: rods-extend timer as a model condition (`powerPlantUpgrading` → `powerPlantUpgraded`) [port `PowerPlantUpdate`]; `upgrade.powerPlant`: `economy.addPowerBonus` on apply, removed on death, capture and disable edges; `overcharge`: `toggleOvercharge` adds the bonus and drains `healthPercentToDrainPerSecond` of max health per second until below the threshold or toggled off.
- `radar` (dish animation timing only, `radarExtending` → `radarUpgraded`) and `upgrade.radar` (`economy.addRadar`, disable-proof flag); `onCreate.grantUpgrade` (A) gives USA its radar at completion.
- Brown-out effects are in the economy (6.1): radar off, `powered` objects `underpowered` (their AI stops by the scheduler rule, so a Patriot holds fire), production slowed.

### 6.9 Upgrades (A, `upgrades/*`)

- The mux (3.6) as `UpgradeModuleHandle`, applied by `world.updateUpgradeModules`; the 15 types: `armorSet` (body flag `playerUpgrade`), `weaponSet` (weapon-set flag `playerUpgrade`), `commandSet` (alt set and trigger), `maxHealth` (add and change type), `locomotorSet` (`normalUpgraded`), `experienceScalar` (add to scalar), `weaponBonus` (bonus flag `playerUpgrade`), `spawn` (OCL), `modelCondition` (sets a condition bit), `subObjects` (show/hide lists sent as a per-object override in the snapshot side channel for the client [the visual-state renderer reads it]), `unpausePower` (stored for M6 special powers), `passengersFire` (contain flag), `grantScience` (economy), `radar`, `powerPlant`.
- `death.removeUpgrade` (UpgradeDie): on death removes the named upgrade from the producer (the Overlord's rider can be bought again).

### 6.10 Containers (C, `contain/*`)

- Open-contain core: capacity by `transportSlots` of passengers, allow and forbid kinds, allies/enemies/neutral, enter and exit sounds as events, damage to passengers on container death (`damagePercentToUnits`), exit delay, number of exit paths, `exitBone` from the importer's bone read (same mechanism as docks) or the container's position.
- Enter behaviour (AI): move to the container, `canContain`, `add`; the passenger leaves the partition, stops updating its locomotion, follows the container's position each tick (`containedBy`), hidden in the snapshot unless `passengersInTurret`.
- `container.transport` (Chinook, Humvee, Troop Crawler, Helix), `container.overlord` (one portable-structure rider created by `upgrade.spawn` with `containInsideSourceObject`; the rider rides in the turret, fires with its own weapons, experience sinks to the rider, the Overlord redirects damage and weapon choice per `OverlordContain`), `container.helix` (transport plus one rider) [behaviour details unverified; port from `OverlordContain.cpp`, `HelixContain.cpp`].
- `evacuate` and `exit` with the exit delay; Chinook lands first (B's flight status) — C calls `ai.chinook` through the AI slot.

### 6.11 Crates, healing, repair dock (C, `crates/*`, `heal/*`; repair dock B)

- `death.dropCrate`: per listed crate data, chance from the logic RNG, filters (`veterancyLevel`, `killedByType`, `killerScience`), weighted choice, crate created at the death position by `findPositionAround`, owner per `ownedByMaker`.
- Crate collide types `crate.money` (money provided + upgraded boost), `crate.veterancy` (level up the collector, optional area), `crate.unit` (spawn units) on the collide pass with the pickup rules of 3.8; crates destroy themselves on pickup; their `deletion` timer is M4.
- `autoHeal` (amount, delay, start delay after damage, radius and whole-player modes, kind filters, upgrade-triggered via the mux, e.g. elite and heroic veterancy upgrades) and `baseRegenerate` (3.8); both `held`/`underpowered` processing per their headers.

### 6.12 Client (D)

**Step 1, `@threat-command/client`.** `git mv` the shared parts of `apps/viewer/src` into `packages/client/src`: `data/*`, `worker/*`, `render/*` except the viewer's own `scene.ts`, `map/*` except the stub pages and camera presets, `dev/devDataPlugin.ts` and `dev/glbPack.ts`. Subpath exports `@threat-command/client/{data,worker,render,map,dev}`. The viewer and the game import them; no viewer behaviour changes (its tests, stub-map probes 9 of 9, Units and Maps modes in Agent Brave). Deep imports `@threat-command/viewer/src/...` are removed from the game.

**Step 2, cameos and labels (importer skin phase).** `skin/ui/*`: parse every `MappedImage` INI (stock profile), convert the referenced atlases (localized path first) to PNG once, write `zh-skin/ui/images.json` (`{name, atlas, rect [x, y, w, h], rotated}`), `zh-skin/ui/atlas/<name>.png`, `zh-skin/ui/cameos.json` (`{kind, id, buttonImage, selectPortrait, upgradeCameos[]}` for objects, upgrades and commands, taken from the skin leftovers and then removed from `unmapped.json` so nothing is counted twice), and `zh-skin/strings/en.json` (the CSF strings that command labels and object names reference). Spec `docs/formats/ui.md`. Missing cameo → placeholder tile with the label (pack rule).

**Step 3, control bar and HUD (DOM over the canvas, no new dependency).** Layout after Zero Hour: bottom bar with portrait, 14-button grid (7 × 2, slot numbers from the command set), queue row (up to 9 entries with progress sweep and cancel on click), money top right, power bar (production vs consumption, brown-out colour), rank stars, radar placeholder panel (dark when no radar). Buttons from `commandButtons` with states; tooltips with label, cost, time.

**Step 4, interaction.** `dozerConstruct` → placement mode: the structure's default-state model as a ghost (shared container cache), rotate with wheel or keys, green or red from `checkPlacement` answered by the worker each animation frame, left-click issues `build`, right-click or Escape cancels. Context right-click (`input/context.ts`, pure, tested): dozer on own unfinished structure → `resumeBuild`, on damaged own structure → `repair`; harvester on warehouse or own center → `dock`; infantry or vehicle on own transport → `enter`; damaged vehicle on own repair pad → `dock`; selected producer on ground → `setRally`; otherwise M4 orders. Rally flag drawn at each selected producer's rally point. Construction visuals: `adjustHeightByConstructionPercent` states lowered by `−h + h × pct / 100` (`W3DModelDraw.cpp:2023–2035`) [verified], construction model conditions, progress bar over buildings under construction or being sold. Floating `+$300` text on `supplyDelivered`.

**Step 5, stock map and skirmish setup.** Terrain, water and static scenery from `@threat-command/client/map` (M3 renderer); sim objects only for placements the sim spawns (6.13). A setup screen: official skirmish map list (players ≥ 2), faction USA or China, start position, opponent "none" or "inert enemy base" (decision S3), money 10,000. Protocol v2: `init {rules, map, skirmish | scenario, seed}`, `query {kind, …}`, `ui` responses, player block and construction in the snapshot.

### 6.13 Setup (D, `setup/*`)

- `spawnMapObjects(world, map)`: creates a sim object for each placement whose template is a structure, a supply source, a unit or a boat (kinds `structure`, `supplySource`, `vehicle`, `infantry`, `aircraft`, `boat`), owner from the placement (neutral when none), complete; everything else (trees, bushes, props, ambient sound markers) stays client scenery. Reported counts by kind.
- `startSkirmish(world, players)`: 3.9 exactly (start building at `player<N>Start`, starting units by `findPositionAround` 0.7–1.3 × bounding sphere radius around `Player_N_Rally` or the offset point), money, relations (each player enemies with the others), `onBuildComplete` for the start building.

---

## 7. Ruleset `gen.rules/2` and the importer (C)

1. **Schema `gen.rules/2`** with validators and regenerated schemas; `docs/formats/ruleset.md` v2 section.
2. **Object natives** from object-level `unmapped`: `buildCompletion`, `isForbidden`, `isPrerequisite`, `isBridge`, `factoryExitWidth`, `factoryExtraBibWidth`, `maxSimultaneousOfType`, `maxSimultaneousLinkKey`, `fence {width, xOffset}`, `skillPointValue[4] | null`, `enterGuard`, `hijackGuard` (all 2,114 objects carry the first four; stock counts verified: exit width 63, fence 56, max-simultaneous 53, link key 25, bib 8, guards 4).
3. **Component configs** for every M5 type, mapper per type in `rules/map/components/` (field lists from each module's `buildFieldParse`; units in names as M2 D2): production, the three exits, `ai.dozer`, `ai.supplyTruck`, `ai.chinook` (with `upgradedSupplyBoostUpgrade: 'zh.Upgrade_AmericaSupplyLines'`), `ai.worker` field only for the GLA boost name (no component), the three docks (with bone geometry), `onCreate.supplyCenter`, `onCreate.supplyWarehouse`, `onCreate.grantUpgrade`, `powerPlant`, `upgrade.powerPlant`, `overcharge`, `radar`, `upgrade.radar`, the 13 other upgrade types with the mux fields, `container.transport`, `container.overlord`, `container.helix`, `death.spawn`, `death.dropCrate`, `death.removeUpgrade`, `spawn`, `crate.money`, `crate.veterancy`, `crate.unit`, `autoHeal`, `baseRegenerate` (empty config), and the hard-coded names (2.3) as fields. `MODULE_MAP` statuses move to `partial`/`ported`; the inventory regenerates.
4. **New kind `crates`** (`CrateData`: `creationChance`, `veterancyLevel`, `killedByType[]`, `killerScience`, `ownedByMaker`, `crates[] {object, weight}`); `death.dropCrate` references it by id. **Ranks** go into `gameData.ranks[]` (decision M5-D4). GameData economy fields (5.6) move out of `unmapped`.
5. **Object creation lists** gain `steps[]` (6.3); `CreateDebris` and the presentation keys of other nuggets go to the skin.
6. **Converter** `threat-command migrate-rules` 1 → 2: re-runs the v2 mappers on v1 `unmapped`; equals a fresh v2 import byte for byte, except dock geometry, which needs `--data` (bones are not in a rules pack; without `--data` geometry is `null` and a warning lists the docks) — the same pattern M4 used for `gameData`.
7. **Real-data tests**: `econ.real.test.ts` with an independent oracle (`oracle/econOracle.ts`, raw INI through `parseIni` and W3D through `readW3d` only) for every new native and config number: GameData economy keys, ranks, crate data, production fields, exit points and delays, truck and Chinook fields, warehouse boxes, dozer repair and bored values, power and radar times, overcharge, contain slots and delays, auto-heal values, and dock bone positions (± 0.001). Asserts the row count per group so an empty table cannot pass.

---

## 8. Gate scenarios (the conformance suite for M5)

Expectation bases are arithmetic from the data (3.x); "± n" is the float32 accumulation tolerance the vector files pin exactly. Synthetic twins on `fixture:base` run in CI with the same shapes and hand-typed numbers.

| File (owner) | Setup | Expectations and basis |
|---|---|---|
| `zh/m5-b-dozer-barracks` (B) | flat 80 × 60; USA dozer 100 from the site; a completed power plant | build accepted; money 10,000 − 600 − 0 = 9,400 at tick 2; `interval constructionBegan → constructionCompleted` = 300 ± 1 (10 s × 30, ratio 5 → 1); barracks health 1,000 at completion; `templateCount AmericaBarracks complete` 1 by tick 300 + travel bound (100 / (30/30 per tick) × 1.6 + 60) |
| `zh/m5-b-dozer-barracks-nopower` (B) | same without the plant | interval = 600 ± 1 (ratio 0 → rate 0.5; quirk 3.2) |
| `zh/m5-a-low-power-build` (A) | USA plant (5), complete war factory (−1), supply center (−1), strategy center (−2) and Patriot (−3): 5 / 7; an enemy tank parked in Patriot range; a dozer builds a barracks | brown-out true from tick 1; barracks interval = 420 (ratio fround(5 / 7) = 0.7142857, rate max(·, 0.5) then min(·, 0.8) = 0.7142857, `trunc(fround(300 / 0.7142857))` = 420; plain float64 gives 419); Patriot `disabled underpowered` and zero `weaponFired` from it for 300 ticks; after `debug.complete` of a second plant (10 / 7) brown-out false and the Patriot fires within its first scan |
| `zh/m5-a-radar-brownout` (A) | China CC, plant (10), war factory (−1), all complete; buy `Upgrade_ChinaRadar` at the CC | money −500 at queue; `upgradeCompleted` 600 ± 1 ticks later (20 s, ratio 10 → 1); `player radar` true; sell the plant: radar false and brown-out true within 1 tick of the plant's `objectDestroyed` (0 / 1) [whether EA drops the plant's energy at sale start or at destruction is unverified; the check uses destruction]; `debug.complete` a new plant: radar true within 1 tick |
| `zh/m5-b-truck-loop` (B) | flat; China supply center (complete), `SupplyDock` 400 boxes 400 units away (centre to centre), one truck at the center | every `supplyDelivered` amount = 300 (4 × 75); `boxGained` intervals 30 within a dock; center processing 12 ticks; dock stock falls by 4 per trip; money after 3,000 ticks within [k × 300] for k in [⌊3,000 / tripMax⌋, ⌈3,000 / tripMin⌉] where trip = 2 × (400 − r_dock − r_center) / (40/30) + 150 + 12 + approach slack (min ×1.0, max ×1.6 + 90) [ESTIMATED travel; exact parts are the per-trip amount and the dock timings] |
| `zh/m5-b-pile-empties` (B) | truck and center next to one `SupplyPileSmall` (50 boxes) | total delivered exactly 3,750 (12 trips of 300 + 1 of 150); pile destroyed (`objectDestroyed`); truck goes to regroup and idles near the center |
| `zh/m5-b-chinook-loop` (B) | USA supply center (complete) spawns its Chinook (`spawn` one-shot); `SupplyDock` 600 away | the free Chinook appears (`unitProduced` or `objectCreated` of `AmericaVehicleChinook`) at tick ≤ 2; `supplyDelivered` = 600 per trip; box interval 36; center processing 87; after `Upgrade_AmericaSupplyLines` completes each delivery = 660 |
| `zh/m5-a-factory-rally` (A) | China war factory (complete) + plant; money 3,000; rally set 200 east; `train ChinaTankBattleMaster count 4` | three queued (2,400 withdrawn), the fourth rejected `cannotAfford`; money 600; first `unitProduced` ≥ 300 ticks after `productionStarted` plus the door opening time (`DoorOpeningTime` frames, from the vector); each tank ends within 60 of its spread rally goal by T; `cancel` of the third entry refunds 800 |
| `zh/m5-a-barracks-pairs` (A) | China barracks (complete) + plant; `train ChinaInfantryRedguard` | one queue entry, 300 withdrawn, two Red Guards produced 9 ticks apart (`ExitDelay` 300 ms), the pair 300 ± 1 ticks after the start |
| `zh/m5-b-sell` (B) | USA barracks (complete, cost 600, refund 0) and supply center (refund 400) | `sold` refunds 300 and 400; objects destroyed 180 ± 2 ticks after `sell` |
| `zh/m5-b-repair` (B) | USA barracks at 500 / 1,000; dozer ordered to repair | health 1,000 after 750 ± 2 ticks of repair (2 %/s × 1,000 / 30 per tick) |
| `zh/m5-a-upgrades` (A) | Crusaders without and with Composite Armor vs the same attacker | armour set `playerUpgrade` selected (`object` check); time-to-kill rises by the armour coefficient ratio from the INI oracle; Overlord Gattling upgrade spawns a rider (`contained` event), buying a conflicting one is rejected `alreadyOwned` or `prerequisites` |
| `zh/m5-c-chinook-transport` (C) | 5 Rangers enter a Chinook, fly 800, evacuate | 5 `contained`; Chinook lands before release; releases 3 ticks apart (`ExitDelay` 100 ms); all Rangers within 60 of the drop point |
| `zh/m5-c-crates` (C) | 10,000 elite Crusader deaths (`debug.kill`) with `EliteTankCrateData` | crate frequency 0.75 ± 0.02; 1000-dollar share 0.75 ± 0.02 of crates; a unit driving over a money crate gains exactly 1,000 |
| `zh/m5-c-heal` (C) | elite Overlord damaged; barracks damaged then left alone | Overlord +10 HP per 30 ticks starting 150 ticks after the last damage; barracks +0.3 per 3 ticks starting 90 ticks after the last damage |
| `zh/m5-d-skirmish-start` (D) | `skirmish` Tournament Desert, USA start 1, China start 2 | each player has its command center at its start waypoint (± 1) and one dozer within 0.7–1.3 × the center's bounding radius; 4 supply docks and 12 piles spawned neutral; no trees spawned; money 10,000 each |
| `zh/m5-d-sandbox-build` (D) | skirmish, USA; the walkthrough's command log recorded from the browser | a replay of the browser session: the same hashes in Node and Chrome (gate criterion 2) |
| `synthetic/m5-*` | `fixture:base` twins of the above plus `determinism-m5` (2 bases, 6 harvesters, 40 units, 3,600 ticks) | CI; per-tick hashes recorded; identical in Node twice and Chrome once |

---

## 9. Cross-cutting concerns

- **Security and privacy:** unchanged: loopback plus tailnet front doors, dev data plugin dev-only and read-only, no EA data in the repo. New skin files stay in `packs/` (gitignored).
- **Infrastructure:** no new ports or services. Game 7110 / 7111 and viewer 7100 / 7101 stay as live services; agent QA uses 7120–7139 (game) and 7102–7109 (viewer) [registry note lists 7120–7139]. After the `@threat-command/client` merge the orchestrator runs `./deploy-dev.sh --restart-only` so both launchd services (`com.dev.threat-command-viewer`, `com.dev.threat-command-game`, both from the canonical checkout) pick up the moved modules; curl both front doors for 200. Secrets: none (no Infisical). Auth: none (M4 D12). LLM: none. Prod: none. The orchestrator also adds 7110 and 7111 to `threat_command.services` in `infra/port-registry.json` (they are only in the note today) [verified].
- **Observability:** every rejection with a reason; debug overlays for footprints, obstacle cells, dock slots and owners, truck state, rally points; scenario runner prints money, power and dock events on failure; `--trace <ref>` adds construction percent, boxes, task.
- **Resilience:** the worker host pauses the sim on a component error (M4); the UI shows the reason. Placement queries are rate-limited to one per animation frame.
- **Performance:** collide pass limited to movers; dock and resource lookups are linear over a player's few centers and the map's warehouses; command-button queries only for the selection and only re-posted on change.
- **Determinism:** money and energy integers; float32 emulation for every EA `Real` frame calculation; production entry ids per producer; all iteration by id; RNG only through `world.rng`.

---

## 10. Acceptance criteria (the gate)

1. `npm run scenario -- packages/sim/scenarios/synthetic` passes every scenario (M4 and M5) in CI; `GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS"` passes every M4 and M5 Zero Hour scenario on solar.io's install.
2. In Chrome (`?scenario=`), `zh/m5-b-dozer-barracks`, `zh/m5-b-truck-loop`, `zh/m5-b-chinook-loop`, `zh/m5-a-factory-rally`, `zh/m5-a-radar-brownout`, `zh/m5-d-sandbox-build` and `synthetic/determinism-m5` produce the hashes recorded headless.
3. Agent Brave walkthrough on Tournament Desert, once as USA and once as China (screenshots, console free of errors, tabs closed): place and finish a power plant, barracks, supply center and war factory with the dozer (ghost turns red on a cliff and next to a supply dock); the free harvester delivers and the money readout rises by 300 (China) or 600 (USA) per trip; queue three units with a rally point and see them gather there; cancel one and see the refund; build past power and see the power bar go red, the radar panel go dark and a Patriot or Gattling cannon stop firing; build a plant and see all three recover; sell a building and get the refund.
4. `threat-command import --profile stock` writes `gen.rules/2` with 0 unaccounted lines and 0 unresolved references; every M5 component type has a native config; `threat-command migrate-rules` on a v1 pack with `--data` equals a fresh v2 import byte for byte; `econ.real.test.ts` passes with its row counts.
5. Every M5 component has `docs/components/<name>.md` with vectors a test reads; the viewer still passes its tests and its Units and Maps modes work after the extraction (Agent Brave check, stub-map probes 9 of 9).

---

## 11. Test strategy

As M4: synthetic fixtures built in code; each acceptance criterion has a named test that the coder has shown to fail by breaking the mechanism, with the evidence in the merge note; test counts asserted with `scripts/assert-test-count.mjs`; vectors in `tests/vectors/<component>.json`; never phrase an expectation in terms of the constant it pins; expectations never come from a sim run.

### 11.1 Mutations that must make named tests fail (each reported)

| # | Owner | Mutation | Must fail |
|---|---|---|---|
| 1 | P0 | Scheduler runs updates of disabled objects regardless of `disabledTypesToProcess` | Patriot brown-out scenario (`weaponFired` 0); scheduler test |
| 2 | P0 | Collide pass skips the second-side `onCollide` | collide unit test (both sides called, mover first) |
| 3 | P0 | Player money omitted from the hash | hash test that changes only money |
| 4 | A | `calcTimeToBuild` in float64 instead of float32 steps | vectors 300 at rate fround(0.8) → 375 and at fround(5/7) → 420 (float64 gives 374 and 419) |
| 5 | A | 0 / 0 energy treated as full power | `m5-b-dozer-barracks-nopower` interval 600 (and the A vector) |
| 6 | A | Money withdrawn at completion instead of queue time | factory-rally money after queue; cancel refund |
| 7 | A | Prerequisites count structures under construction | prerequisite unit test (war factory not buildable while the supply center is at 50 %) |
| 8 | A | `train` skips the command-set membership check | command test: training a template not in the set is `notInCommandSet` |
| 9 | A | Quantity modifier ignored | barracks-pairs scenario (two Red Guards) |
| 10 | A | Upgrade mux ignores `conflictsWith` | upgrade test: second Overlord rider rejected or not applied |
| 11 | A | Brown-out does not disable radar | radar-brownout scenario |
| 12 | B | Construction health not grown per frame (only set at completion) | dozer-barracks health check mid-build (500 ± 4 at half time) |
| 13 | B | Footprint not added as an obstacle until completion | path test: a unit's path crossing a just-placed site re-routes |
| 14 | B | Supply-border test uses the radius once instead of `2 × SupplyBuildBorder` | placement vector next to a supply dock |
| 15 | B | Warehouse gives the box when the truck is full | truck-loop per-trip amount 300 (would be 375) and dock interval 150 |
| 16 | B | Truck delay per action ignored (all boxes at once) | `boxGained` interval 30 |
| 17 | B | Sell refund ignores `refund` (always 50 %) | sell scenario supply center 400 (would be 1,000) |
| 18 | B | Dock geometry ignored (dock at centre) | dock unit test with the bone positions; USA center approach slots |
| 19 | C | Crate chance not applied | crate frequency 0.75 ± 0.02 |
| 20 | C | Base regeneration starts immediately after damage | heal scenario start tick 90 |
| 21 | C | Exit delay ignored on evacuate | chinook-transport release spacing 3 |
| 22 | C | Mapper leaves `MaxBoxes` in `unmapped` and the sim falls back to a default | mapper test; econ real test row; truck-loop amount |
| 23 | D | Placement ghost uses a client-side legality copy instead of the worker answer | context/placement test with a sim-only rule (supply border) |
| 24 | D | Snapshot drops the construction field | protocol round trip; walkthrough shows buildings at full height while building |
| 25 | D | Context right-click on own unfinished building issues `move` | `input/context.ts` test |

Equivalent mutants to state, not count: `MultipleFactory` (stock 1.0, so the factory-count rule cannot be seen on stock data; the synthetic fixture uses 0.8); `buildSpeed` (stock 1.0) likewise.

---

## 12. Work packages

Four coders after phase 0, on the files of 4.2. **Merge early**: each package merges a first vertical slice within its first day — A: economy plus `train` plus default exit; B: placement plus construction plus dozer build; C: the v2 mappers for production, exits, dozer, truck, docks, power and radar; D: the `@threat-command/client` extraction — so the others build against real code, not fakes (M4's lesson: `aiFakes` hid a chokepoint failure until integration).

### Phase 0 — contracts, kernel hooks, minimal economy, scenario v1 (orchestrator or one coder, ≈ 2.5 days)

0. **M4 follow-up check:** the integration merge is in `main`; `EngineParts` uses real components (no `aiFakes` in `scenario/assembly.ts`); `npm run scenario -- packages/sim/scenarios` green, zh scenarios green with `GEN_REAL_REQUIRED=1`, golden hashes recorded; the M4 calibration table exists. Anything missing is finished here first.
1. `contracts.ts` additions (section 5) and `index.ts` exports; `simConditions.ts` disabled names; `@threat-command/packs` v2 types and component config types and descriptors for every M5 type (C refines with a note); scenario v1 types and validator.
2. Kernel: disabled flags and scheduler rule (with EA values for M4 factories), `wakeIn`, `setDisabled`, `updateUpgradeModules`, `giveObjectUpgrade`, `completeConstruction`, collide pass, object fields, `debug.*` handlers, sell-list tick step, AI behaviour hook in `ai/machine.ts` / `ai/basic.ts`.
3. Minimal real economy (`player/economy.ts`): money, energy accounting on the world hooks, brown-out and `underpowered`, upgrade and science sets; stub services `ocl` (emits `oclRequested`), `buildAssistant`, `resources`, `findPositionAround` (returns the center), `setup/*`, `ui/query.ts` (buttons from the command set, all `active`).
4. Content compiler v2 fields (5.6) reading `gen.rules/2` (and v1 with defaults); snapshot v2; scenario runner v1 (new fields, commands, checks, `skirmish` block calling `setup`).
5. `parts/{index,a,b,c,d}.ts` wired into `scenario/assembly.ts` and the game's `SimHost`; `tests/fixtures/base.ts` with `fixture:base` (a USA-like and a China-like base: command centers, dozers, barracks, power plants, supply centers, warehouse, truck, Chinook, war factory, one tank, three upgrades, command sets, a crate data, an OCL; literal values).
6. Re-record the M4 golden hashes once (player block in the hash) with a commit message saying so; outcome expectations must pass unchanged.
7. This plan as `docs/plans/milestone-5.md`, ADRs for section 14, `docs/formats/scenario.md` v1, stubs for every new spec page.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim packages/packs --reporter=json --outputFile=.scratch/p0.json \
 && node scripts/assert-test-count.mjs .scratch/p0.json 1300 \
 && npm run scenario -- packages/sim/scenarios/synthetic \
 && GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS" \
 && npx vite build apps/game --logLevel error
```
(1300: the sim and packs suites held 1,059 passing tests when phase 0 started, not the 400 this plan first guessed; phase 0 ends with 1,304. The work packages' own minimums below count their own directories and stay as written.)

### WP-A — Economy, commands, production, upgrades, power (≈ 26)

**Provides:** `player/*` complete (rank, radar, cost and time with the energy penalty), `commands/*`, `production/*`, `upgrades/*`, `power/*`, `ui/query.ts`, `onCreate.grantUpgrade`, `death.removeUpgrade`; specs `player-economy`, `rank`, `commands`, `command-availability`, `production`, `production-exit`, `upgrades` (one page per type family), `power`, `radar`, `overcharge`.
**Consumes:** P0; B's dozer slot and build assistant (for `build`, `sell`); C's OCL (`upgrade.spawn`) and contain (`passengersFire`); C's v2 configs for real data.

Acceptance criteria:
1. `calcTimeToBuild` vectors (ratio ≥ 1, 0 / 0, 5 / 6, 5 / 7, handicap 1, multiple-factory fixture 0.8) pass and fail under mutations 4 and 5.
2. Production: queue, refund, door timing, quantity modifier, exit delay and burst vectors; `m5-a-factory-rally` and `m5-a-barracks-pairs` pass; mutations 6 and 9 fail them.
3. Commands: every rejection reason has a test; availability for each M5 button type equals the handler's acceptance on the same state (property test over 200 random states of `fixture:base`); mutations 7 and 8 fail.
4. Upgrades: each of the 15 types has a unit test against real B/C components where it touches them; mux vectors (any, all, conflicts, removes); mutation 10 fails.
5. Power: `m5-a-radar-brownout` and `m5-a-low-power-build` pass; mutation 11 fails.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim/tests/{player,commands,production,upgrades,power,ui} --reporter=json --outputFile=.scratch/a.json \
 && node scripts/assert-test-count.mjs .scratch/a.json 90 \
 && npm run scenario -- packages/sim/scenarios/synthetic/m5-a-*.json
# integration: GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh/m5-a-*.json --packs "$GEN_PACKS"
```

### WP-B — Construction, dozer, docks and supply (≈ 21)

**Provides:** `construction/*`, `ai/dozer/*`, `ai/dock/*`, `dock/*`, `supply/*`, `spatial/findPosition.ts`, `path/*` obstacle and zone changes; specs `placement`, `construction`, `sell`, `dozer`, `dock`, `supply-truck`, `chinook`, `resource-gathering`, `find-position`.
**Consumes:** P0 economy; A's exit slot (supply-center exit calls `startGathering`); C's v2 configs and dock geometry; C's contain slot (Chinook availability).

Acceptance criteria:
1. Placement vectors (edge distance, flatness 10, cliff and water, overlap, removable objects, supply border, factory exit lane, clear path) pass; mutation 14 fails.
2. Construction and repair: `m5-b-dozer-barracks`, `-nopower`, `m5-b-repair`, `m5-b-sell` pass; mutations 12, 13, 17 fail.
3. Docks: approach-queue vectors (reserve, advance, clear to enter, cancel) with bone and dynamic geometry; mutation 18 fails.
4. Supply: `m5-b-truck-loop`, `m5-b-pile-empties`, `m5-b-chinook-loop` pass; mutations 15 and 16 fail.
5. `findPositionAround` vectors (ring order, angle alternation, blocked samples) pin outputs.

Done condition:
```bash
npm run typecheck && npx vitest run packages/sim/tests/{construction,dozer,dock,supply,findPosition,path} --reporter=json --outputFile=.scratch/b.json \
 && node scripts/assert-test-count.mjs .scratch/b.json 140 \
 && npm run scenario -- packages/sim/scenarios/synthetic/m5-b-*.json packages/sim/scenarios/synthetic/chokepoint.json
```
(140 includes M4's path tests, which must still pass.)

### WP-C — Importer v2, then OCL, containers, crates and healing (≈ 22)

**Part 1 first (merge on day 1 or 2):** section 7 complete. **Part 2:** `ocl/*` (runtime, `death.spawn`, slow-death phase hook, one-shot `spawn`), `contain/*` and the enter/exit behaviours, `crates/*`, `heal/*`; specs `ocl`, `spawn`, `contain`, `overlord-contain`, `crates`, `auto-heal`, `base-regenerate`, `ruleset.md` v2.
**Consumes:** P0 types; A's mux (`passengersFire`, upgrades that spawn riders), B's Chinook flight status for evacuate.

Acceptance criteria:
1. Every M5 component type has a mapper test with a literal expected config from a hand-written block, and every consumed key leaves `unmapped` (mutation 22); real import 0 unaccounted, 0 unresolved, configs validate for all objects.
2. `migrate-rules` 1 → 2 equality with `--data` on synthetic and real data; dock geometry warning without it.
3. `econ.real.test.ts` passes with asserted row counts (≥ 120 values) on solar.io's install.
4. OCL: disposition vectors, `containInsideSourceObject` rider, count, owner; the M4 slow-death `oclRequested` now spawns (test against a real slow death).
5. `m5-c-chinook-transport`, `m5-c-crates`, `m5-c-heal` pass; mutations 19, 20, 21 fail.

Done condition:
```bash
npm run typecheck && npx vitest run packages/importer/tests/rules packages/packs/tests packages/sim/tests/{ocl,contain,crates,heal} --reporter=json --outputFile=.scratch/c.json \
 && node scripts/assert-test-count.mjs .scratch/c.json 120 \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/{rules,econ}.real.test.ts \
 && npm run scenario -- packages/sim/scenarios/synthetic/m5-c-*.json
```

### WP-D — Client and skirmish setup (≈ 15)

**Provides:** `packages/client/**`, viewer import rewrites, `apps/game/**` (6.12), importer `skin/ui/*` and its pipeline hook, `@threat-command/packs` ui schemas, `docs/formats/ui.md`, `setup/*` in the sim (6.13).
**Consumes:** P0 protocol, snapshot v2 and `ui/query.ts` stub (real from A when merged); B's `checkPlacement` via the build assistant.

Acceptance criteria:
1. Extraction: viewer tests and build pass unchanged; stub-map probes 9 of 9; Agent Brave check of viewer Units and Maps modes on a QA port (7102–7109); no `@threat-command/viewer/src` import remains in `apps/game` (grep test).
2. Cameos: `zh-skin/ui/*` validates; every command button in the command sets reachable from the USA and China factions resolves to an image (count taken from the data and asserted); rotated images crop correctly (unit test with a synthetic atlas).
3. Client unit tests: protocol v2 round trip including construction and the player block (mutation 24), context commands (mutation 25), placement mode against worker answers (mutation 23), queue display model, count asserted.
4. `m5-d-skirmish-start` passes on Tournament Desert; `setup` unit tests on `fixture:base` (start building at the waypoint, units 0.7–1.3 × radius, trees not spawned).
5. Browser: gate criterion 3 walkthrough on port 7120+ with screenshots and console logs; `curl -sk https://<host>:7111/` 200 after `./deploy-dev.sh --restart-only`.

Done condition:
```bash
npm run typecheck && npx vitest run packages/client apps/viewer/tests apps/game/tests packages/importer/tests/skin packages/sim/tests/setup --reporter=json --outputFile=.scratch/d.json \
 && node scripts/assert-test-count.mjs .scratch/d.json 80 \
 && npx vite build apps/viewer --logLevel error && npx vite build apps/game --logLevel error \
 && ! grep -rn "@threat-command/viewer/src" apps/game/src \
 && curl -sfk -o /dev/null https://<host>:7111/ && curl -sfk -o /dev/null https://<host>:7101/
```

### Phase 2 — integration (orchestrator plus one coder, ≈ 2 days)

Run every zh scenario on the real import; replace ESTIMATED travel bounds with measured-independent ones where the data allows (dock timings and amounts are already exact); record hashes headless and confirm them in Chrome; record the sandbox walkthrough's command log as `zh/m5-d-sandbox-build.json`; run the reference-oracle side-by-side for the 0 / 0 production penalty and the float32 build-time cases in the TheodoryLabs WebAssembly port (fidelity layer 3) and file the result against decision S1; run `determinism-m5` in Chrome; stress profile; regenerate the inventory; reconcile `TASKS.md`, `PROJECT_STATUS.md`, `LAST_CHAT.md` after merging and deploying.

### Order and parallelism

```
P0 ──┬─> WP-C part 1 (rules v2) ─merge─> WP-C part 2 (OCL, contain, crates, heal) ───────┐
     ├─> WP-A economy+train+exit ─merge─> production, upgrades, power, commands, ui ──────┤
     ├─> WP-B placement+construction+dozer ─merge─> docks, supply, Chinook ───────────────┼─> phase 2: real gate,
     └─> WP-D @threat-command/client ─merge─> cameo import ─> control bar, placement, setup ─────────┘   Chrome hashes, walkthrough
```

Merge order: C part 1 first (real configs), then A's and B's first slices, D's extraction (touches only apps and the new package), then the rest as they finish. Rollback: each package reverts as one merge; `gen.rules/2` is new output and v1 packs convert with `migrate-rules`; the viewer extraction reverts as one merge with the import rewrites.

Sizes: P0 2.5; A ≈ 26; B ≈ 21; C ≈ 22 (importer 7, sim 15); D ≈ 15; integration 2 → ≈ 89 [relative estimate; M4 shows wall clock is a small fraction].

---

## 13. Risks and trade-offs

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Float32 and x87 precision decide frame counts (build time, construction percent, sell) | Medium / medium | `fround` per operation; vectors pin each case; the reference port settles disputes in phase 2 |
| Dock and contain behaviour depends on bones the importer must read correctly | Medium / high | Oracle compares importer geometry to an independent W3D read; dock unit tests with real bone positions; debug overlay of slots |
| Docking queues, pathing and moving buildings interact (trucks blocking each other at a center, a new footprint cutting a path) | High / medium | Port EA's approach-queue model rather than inventing one; invalidate-and-repath on obstacle change; truck-loop scenarios with two trucks and with a structure placed across their route |
| The client control bar is a lot of UI | Medium / medium | DOM over the canvas, one pure availability source in the sim, ZH layout without importing `.wnd` (S2) |
| A sim WP waits on real configs | Medium / medium | C's part 1 merges first; P0's `fixture:base` lets A and B build on literal configs from day one |
| Upgrade types touch components of three packages | Medium / medium | Contract slot extensions in P0; each upgrade test runs against the real component, not a fake |
| Hash churn | High / low | One planned re-record in P0; outcome checks are the real tests |
| Collide pass slows big games | Low / medium | Movers only; dispatch only where a collide component exists |
| Scope growth from "base building" (mines, heal barracks, science purchase, special powers) | Medium / medium | Section 15 lists them as M6; solar.io can pull any in (S4) |

**Alternatives considered**
- *Dock positions computed from geometry* (no bones) vs *bones imported into rules* (chosen): computed positions would not match the art and the original's queues; reading the bones once at import keeps the sim free of art and keeps EA's layout.
- *Command availability in the client* vs *in the sim* (chosen): EA's logic checks the command set too (3.4), the M6 AI needs the same checks, and two copies would drift.
- *Placement legality on the main thread* vs *worker query* (chosen): the main thread has no world; a one-frame-late answer is invisible to the player.
- *Import ControlBar.wnd* vs *own DOM layout with ZH cameos* (recommended, S2): `.wnd` needs a window-layout importer and the stock `WindowZH.big.bak` profile rule; it belongs with menus later.
- *Debris as sim objects* (EA) vs *presentation* (chosen, M5-D3): debris has no gameplay effect; keeping it out of the sim keeps hashes and snapshots small.
- *One importer WP for all v2 mappers* (chosen, as M4's WP-D) vs *mappers written by each sim owner*: one owner keeps the ledger, statuses and migrate converter consistent; C's part 1 is small enough to land first.

---

## 14. Decisions

### For the orchestrator (recommendations)

| # | Question | Recommendation |
|---|---|---|
| M5-D1 | Port EA's command availability into the sim and use it for both validation and the control bar | **Accept** |
| M5-D2 | Dock and exit bones read by the importer into `gen.rules/2` component configs; `migrate-rules` needs `--data` for them | **Accept** |
| M5-D3 | OCL `CreateDebris` and other presentation keys go to the skin; debris not rendered in M5 | **Accept** (known gap) |
| M5-D4 | `CrateData` as a new kind `crates`; ranks as `gameData.ranks[]` | **Accept** |
| M5-D5 | Float32 emulation (`Math.fround` per step) for EA `Real` frame arithmetic | **Accept** |
| M5-D6 | Map placements become sim objects only for structures, supply sources and units; trees, props and sound markers stay client scenery; construction hides scenery in the footprint via an event | **Accept** |
| M5-D7 | Obstacle changes invalidate and re-path instead of EA's path patching | **Accept**; revisit if the feel check says units stall |
| M5-D8 | Scenario format `gen.scenario/1`, v0 files valid without conversion | **Accept** |
| M5-D9 | One planned re-record of M4 golden hashes in P0 | **Accept** |
| M5-D10 | Collide pass in the partition step for movers, dispatching only to collide components; physical collision response stays M6 | **Accept** |

### For solar.io

| # | Question | Recommendation |
|---|---|---|
| S1 | EA's source makes every build take twice as long while a player has no power plant and no consumers (0 / 0 energy reads as ratio 0), e.g. the first dozer from the command center takes 10 s, not 5 s. Port it as written, or treat "no consumers" as full power? | **Port as written**, and check it in the reference port in phase 2; flip one function if the original plays differently |
| S2 | Control bar look in M5: our own HTML control bar laid out like Zero Hour's with the real cameos, money and power readouts; or import the original `ControlBar.wnd` layout (window importer, stock `WindowZH.big.bak` rule, ≈ 4–6 more agent-days) | **Own layout now**, `.wnd` with the menus later |
| S3 | Sandbox opponent: an inert enemy base at another start (something to attack and to test power and radar against), or an empty map | **Inert enemy base** (command center plus dozer, no AI) |
| S4 | Base-building items left for M6, never in the M5 list: China mines (`generateMinefield`), barracks healing (`container.heal`), general promotions and science purchase, special powers, combat drop, garrisoning civilian buildings and tech buildings (oil derricks), stealth, flammable. Keep them in M6? | **Keep in M6**; any can be pulled in at about 1–5 agent-days each |

---

## 15. Not in M5 (stated so the gate is honest)

Unported and reported as such when spawned: `generateMinefield`, `container.heal`, `container.garrison`, `techBuilding`, `stealth`, `stealthDetector`, `flammable`, `death.fireWeapon`, `power.*` special powers, `specialAbility`, `onCreate.veterancy`, `onCreate.preorder`, `ai.deliverPayload`, `squish`, collision response, fog of war and shroud (placement's shroud check passes everything), victory conditions, minimap (the radar panel shows only on and off), skirmish AI (D1, M6), science purchase, combat drop and rope evacuation, line-build walls, GLA workers and salvage, roads and bridges (M3b; Winding River and Heartland Shield still have no ground route), debris and FX.

---

## 16. Architecture verdict

**Safe to start with caveats.** The economy, production, construction, dock, supply, power, upgrade and crate rules are verified against EA source and the stock data, the dock bones are confirmed in the stock models, the contracts in section 5 are concrete, and the four packages own disjoint files with merge-early first slices. Caveats: phase 0 step 0 must confirm the M4 integration landed with real parts; solar.io's S1–S4 can be answered while P0 runs (S1 only changes one function, S2 and S3 only WP-D's later steps); the travel-time bounds marked ESTIMATED in section 8 are tightened in integration while every per-trip amount, box interval, build frame count and refund is exact from the data.
