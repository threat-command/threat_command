# Milestone 6b — The full USA and China roster: implementation plan

Oct 19, 2026 · systems-architect-planner · for repo `main` at `18cbcd4` plus the every-locomotor work in flight

**How claims are marked.** **[verified]** = checked this session in EA's GPL source under `.ref/CnC_Generals_Zero_Hour/GeneralsMD/Code/GameEngine` (file and line), in a fresh real import (`npm run threat-command -- import --data "$GEN_ZH_DATA" --out /private/tmp/gen-packs-m6b-plan --profile stock --maps official`: 59.7 s, `gen.rules/3`, 237,359 lines, 0 unaccounted, 0 unresolved, 12 `skirmishAi` plans), in the repo's code, or by running code (the component registry was listed by building `realParts` on the real content). **[unverified]** = an estimate or an assumption the owner confirms before relying on it. Sizes are M2 agent-days (S 0.5, M 1, L 2, XL 5); they are relative weights (M6's ≈ 103 took about 4 h of wall clock).

**Work in flight, not planned over.** A coder is finishing every locomotor type (`move/*`, `path/*`: CLIMBER, water, rubble, legs `minSpeed`, thrust, and the wander, panic, taxiing, supersonic, sluggish and freefall sets). Phase 0 step 0 checks it landed; nothing below edits `move/*` or `path/*`.

**Inventory scripts** (scratchpad, not the repo): `roster.py` walks each faction's start objects, its command sets, the science-purchase sets `PurchaseScienceCommandSetRank1/3/8` and `SpecialPowerShortcutCommandSet`, then follows every reference (OCLs, weapons, unmapped tokens) to a closure; `registry2.ts` lists the factories `realParts` registers. Phase 0 commits a version of the first as `scripts/make-roster.mjs` (ids only, no values).

---

## 1. Summary

M6 made a real skirmish with a core roster. M6b makes **all eight USA and China sides** playable in skirmish: USA, the Air Force, Laser and Superweapon generals, China, and the Infantry, Nuke and Tank generals. That means every buildable object (223 across the eight sides), every upgrade (46), every science (58) and every special power (43 templates), plus the machinery behind them:
- general promotions;
- the special-power framework, every power and the superweapons;
- stealth and detection;
- garrisons and the civilian buildings on stock maps;
- tech buildings and capture;
- mines;
- drones (the general `slaved` framework M8's Drone Operator needs);
- Strategy Center battle plans;
- the remaining unit behaviours.

The skirmish AI uses all of it.

**Three findings shape the plan.**
1. **The generals are separate object sets, not upgrades.** Each general has its own command centre, dozer and command sets (`AirF_`, `Lazr_`, `SupW_`, `Infa_`, `Nuke_`, `Tank_`: 164 of the 223 buildable ids) [verified, `zh.Faction*` entries]. Their module types are almost all shared with the base factions, so adding the generals costs data and tests, not new mechanics. The importer already compiles the AI plans of all 12 sides (`skirmishAi.json`: 316–330 scripts each) [verified]. They differ from base USA and China only in a handful of objects. Air Force, Laser and Superweapon lack the Biohazard Tech and Paladin, and two of them lack the Crusader or the Tomahawk. Infantry swaps the Red Guard and the tanks for the Mini Gunner. Tank adds the Emperor in place of the Overlord, Inferno and Nuke Cannon [verified, roster diff].
2. **Special powers do not reach the sim today.** `specialPowers.json` is imported (79 templates), but neither the CLI (`packages/sim/cli/scenario.ts:121`) nor `compileContent` loads it [verified]. Every power module type is imported with an empty config and its INI lines in `unmapped` [verified]. `RadiusCursorRadius` is filed as skin (`zh-skin/unmapped.json`, 47 lines), but EA's AI uses it as the targeting radius (`ScriptActions.cpp:4176–4178`) [verified]. 45 OCLs have their whole `DeliverPayload` nugget in `unmapped`, so their `steps` list is empty (A-10, carpet bombs, paradrops, Daisy Cutter, napalm strike) [verified]. So `gen.rules/4` is mostly mapping work.
3. **About 49 rules module types used by the eight sides have no factory, and ten more appear only on map-placed civilian and tech objects** [verified, registry against closure, section 4]. Their EA source totals ≈ 92 agent-days by the M2 rule. Seven partly ported types need finishing (≈ 15). Then come the framework (powers and sciences), the importer, the AI, the client and scenarios.

**Work split:** phase 0 adds the following, all as real code:
- the power and science kernel: timers, the command, availability;
- the owner-change kernel;
- named map objects;
- the content, rules, map and scenario types;
- the full roster;
- `fixture:m6b`.

Then four coders work on disjoint files:
- **A** powers and superweapons: every `power.*` module, airborne delivery, the particle cannon, the neutron missile, the Spectre, EMP, leaflets and Frenzy.
- **B** vision, containers and the map world: stealth and detection, garrisons, civilian buildings, tech buildings, battle plans and spy vision, mines.
- **C** the remaining unit behaviours: special abilities (capture, TNT, charges, hacks), drones and spawn modes, point defence, deploy styles, assault transports, the Combat Chinook drop, pilots, poison and cleanup, flame streams, subdual and the special damage types.
- **D** importer `gen.rules/4` first (it feeds everyone), then the client, then AI completion last.

Size ≈ 162 agent-days: P0 6, A ≈ 40 (A2 overflow ≈ 10), B ≈ 40, C ≈ 39, D ≈ 33, integration 4. This is above the roadmap's 112–122 (`milestone-7.md` §16). That estimate predates two additions: the six general sub-factions (solar.io's gate now names them) and the map civilians and tech objects (≈ 12). It also did not size the client and the AI explicitly.

---

## 2. Gate (proposed) and why

**Gate.** On solar.io's install, each of the eight USA and China sides plays a skirmish on a stock map against a Medium AI of any of the eight, with the full roster and no filter beyond "USA and China sides only". Every buildable object, upgrade, science purchase and special power of that side works as EA's data says, and the AI uses them. Proven by:
1. conformance scenarios whose expected values are computed from the INI by an independent oracle (headless and in Chrome, same hashes);
2. one headless AI-vs-AI game per general pairing (4 × 4 = 16) with outcome bounds;
3. an Agent Brave walkthrough.

**Why this gate.** solar.io asked for the whole game without stopping, and the brief names the eight sides. GLA is a later milestone, but every mechanism here is built generally (stealth, garrisons, special abilities, mines, the payload aircraft, the owner change) so GLA reuses it. Bridges and roads stay with M3b (roadmap item 3), and trains go with them: `ai.railroad` is used by 5 train objects on map placements, none buildable (S2). A gate of "playable" without per-power scenarios would let a power ship dead: the "unreachable feature" shape of the testing rules. So every power has a scenario, and every scenario pins numbers from data.

---

## 3. Verified facts the design rests on

### 3.1 Roster [verified, `roster.py` on the fresh import]

| Side (faction id) | Buildable | Upgrades | Powers | Sciences | Closure objects |
|---|--:|--:|--:|--:|--:|
| USA (`zh.FactionAmerica`) | 30 | 18 | 16 | 18 | 111 |
| Air Force (`…AmericaAirForceGeneral`) | 28 | 18 | 17 | 19 | 137 |
| Laser (`…AmericaLaserGeneral`) | 27 | 18 | 17 | 17 | 138 |
| Superweapon (`…AmericaSuperWeaponGeneral`) | 27 | 17 | 16 | 19 | 165 |
| China (`zh.FactionChina`) | 29 | 21 | 16 | 19 | 177 |
| Infantry (`…ChinaInfantryGeneral`) | 26 | 14 | 17 | 19 | 172 |
| Nuke (`…ChinaNukeGeneral`) | 29 | 21 | 16 | 18 | 186 |
| Tank (`…ChinaTankGeneral`) | 27 | 19 | 16 | 21 | 174 |
| **Union** | **223** | **46** | **43** | **58** | **397** |

Base USA buildable: CC, Power Plant, Barracks, Supply Center, War Factory, Airfield, Strategy Center, Patriot, Fire Base, Particle Cannon, Supply Drop Zone, Dozer, Chinook, Ranger, Missile Defender, Pathfinder, Colonel Burton, Biohazard Tech, Humvee, Medic (ambulance), Sentry Drone, Crusader, Paladin, Tomahawk, Avenger, Microwave, Comanche, Raptor, Aurora, Stealth Fighter. Base China adds to the M6 list: Bunker, Internet Center, Nuclear Missile Launcher, Hacker, Black Lotus, Dragon, ECM, Inferno, Nuke Cannon, Troop Crawler, Listening Outpost. The general differences are in finding 1. Generated objects are in the closure, not the buildable list. They include the drones (Battle, Hellfire, Scout, Spy, Point Defense), the payload aircraft (A-10, B-52, B-3, cargo plane, MiG napalm striker), the Spectre gunships, parachutes, mines, sticky bombs and the neutron missile.

The 43 power templates and the modules that implement them [verified, `SpecialPowerTemplate` lines in module blocks]:
- **`power.spawn` (OCL), 21 templates.** USA: A-10 (plus `AirF_`), carpet bomb (`AirF_`), Daisy Cutter, leaflet drop (plus `Early_`), paradrop (plus `Infa_`), Spy Drone, Spy Satellite, Emergency Repair (plus `Early_`). China: artillery barrage, carpet bomb (plus `Early_` and `Nuke_`), cluster mines, EMP pulse, Frenzy (plus `Early_`), napalm strike, tank paradrop. The neutron missile also uses it.
- **`power.ability` + `specialAbility`, 12 templates:** captures (Ranger, Red Guard, Black Lotus), TNT, Burton's timed and remote charges, laser-guided missiles, the Black Lotus vehicle hack and cash steal, the Hacker's building disable, and the Helix napalm and nuke bombs.
- **`power.ability` + a superweapon update:** `particleUplinkCannon`, `spectreGunship` (2 templates).
- **One template each:** `power.cashHack` (Cash Hack), `power.spyVision` (CIA Intelligence), `power.cleanupArea` (ambulance), `battlePlan`.
- `death.powerCompletion` closes 7 of them (it tells the power its aircraft or missile is done).
- `Lazr_LaserCannon` is in the Laser shortcut set, but no module in the closure names it [unverified: likely dead data; the coder confirms and reports].

### 3.2 Special powers in EA [verified]

| Fact | Source |
|---|---|
| Template fields: `ReloadTime`, `RequiredScience`, `PublicTimer`, `SharedSyncedTimer`, `DetectionTime`, `ViewObjectDuration`, `ViewObjectRange`, `RadiusCursorRadius`, `ShortcutPower`, `Enum` | `Common/RTS/SpecialPower.cpp:195–212` |
| A module on a finished object starts recharging at creation, unless the timer is shared-synced. `StartsPaused` pauses it until an upgrade unpauses it | `SpecialPowerModule.cpp:100–127` |
| Shared-synced timers live on the player (`resetOrStartSpecialPowerReadyFrame`, `getOrStartSpecialPowerReadyFrame`, `expressSpecialPowerReadyFrame`), so two command centres share one A-10 timer; firing either resets it | `SpecialPowerModule.cpp:389–425`, `Player.cpp:3293–3366` |
| Buying a power's `RequiredScience` wakes every module with that science and makes it **ready at once** (`onSpecialPowerCreation` then `setReadyFrame(now)`) | `Player.cpp:2535–2585`, `SpecialPowerModule.cpp:202–232` |
| Ready = not paused and frame ≥ available frame; pausing shifts the available frame by the paused time | `SpecialPowerModule.cpp:289–312, 752–776` |
| Science purchase: `isCapableOfPurchasingScience`, then spend `purchaseCost` points and `addScience` | `Player.cpp:2601–2621` |
| Ranks in this install: 5 (skill points 0 / 800 / 1500 / 2500 / 5000; purchase points 1, 1, 1, 1, 3). Sciences are gated on `SCIENCE_Rank1` (18), `Rank3` (54) and `Rank5` (10). The "Rank8" command sets hold the rank-5 buys; `Command_FAKECOMMAND_PurchaseScienceMOAB` is a placeholder button | fresh import `gameData.ranks`, `sciences.json`, `commandSets.json` |
| Power commands: `specialPower` (83), `specialPowerFromShortcut` (47), `purchaseScience` (82). Targeting options: `needTargetPos` 105, `needTargetEnemyObject` 34, `needTargetNeutralObject` 30, `needTargetAllyObject` 6, `needSpecialPowerScience` 133 | fresh import `commands.json` |

### 3.3 The AI's use [verified]

- `SKIRMISH_FIRE_SPECIAL_POWER_AT_MOST_COST`: the radius is max(50, `RadiusCursorRadius`). The AI fires the first *ready* module among its team members' objects at `computeSuperweaponTarget` (`ScriptActions.cpp:4166–4231`). The search:
  - takes the enemy's structure bounds (the whole map if it has none);
  - walks a grid of at most 10 × 10 in one of four directions, drawn by RNG;
  - scores each cell by the value of enemy units and structures within 2 × radius;
  - refines with an 11 × 11 pass at radius / 10 steps.

  Two EA quirks are ported as written (S1): only x is shrunk by the radius, and the refinement uses `(x−5)` for both axes, so it searches a diagonal (`AIPlayer.cpp:1144–1290`). Cluster mines instead go on the base's edge toward a `Center`/`Flank`/`Backdoor` path, again chosen by RNG (`AISkirmishPlayer.cpp:1135–1177`).
- Skill sets: the AI picks one of its side's sets at random once, then buys its sciences in order while it can (`AIPlayer.cpp:2932–3000`). Our draw comes from the controller stream, `ctx.rng` (M6 decision), not the logic stream.
- `TEAM_ENTER_NAMED` orders a team into a **named map object** (`ScriptActions.cpp:1547–1563`). All 24 "Garrison Orders" scripts per side target `PlayerN GarrisonM` names, gated by `NAMED_NOT_DESTROYED`. 32 of the 64 official maps carry 267 such names, 263 of them on garrisonable buildings [fresh import]. Map placement names are not kept by `setup/mapObjects.ts` today.
- Compiled-AI ledger: every USA and China side leaves `skirmishFireSpecialPowerAtMostCost` (9–12 scripts) and `teamEnterNamed` (24) unsupported. The rest (1 script each) are `SKIRMISH_WAIT_FOR_COMMANDBUTTON_AVAILABLE_ALL`, `TEAM_STOP_SEQUENTIAL_SCRIPT`, `TEAM_ALL_USE_COMMANDBUTTON_ON_NEAREST_OBJECTTYPE` and `RECRUIT_TEAM`. The AI registers 9 actions and 7 conditions as inert stand-ins (`aiplayer/actions/index.ts:258–262`, `conditions/index.ts:259–262`), and `economy.ts:210` skips skill sets.

### 3.4 Other mechanisms [verified unless marked]

- **Battle plans:** a per-player bonus held in `Player`:
  - **Bombardment**, **Hold the Line** (armour damage ×0.9) and **Search and Destroy** (sight ×1.2); the Strategy Center itself gets sight ×2.0 and detects stealth under S&D, and max health ×2.0 (ratio kept) under Hold the Line;
  - members are `INFANTRY CAN_ATTACK VEHICLE` minus `DOZER STRUCTURE AIRCRAFT DRONE`;
  - changing plan paralyses members for 5,000 ms, and the plan animation lasts 7,000 ms;
  - new objects get the active bonus (`Player.cpp:1082–1092, 3406–3440`, `Object.cpp:550`, stock `AmericaStrategyCenter` block).
- **Garrisons** (`GarrisonContain.cpp`, 2,061 LOC):
  - fire points come from `FIREPOINT` bones per damage state (pristine, damaged, really damaged; `:1306–1390`);
  - occupants are matched to the fire points nearest their targets;
  - the building heals its occupants;
  - its apparent owner is the occupants' player (`:1191–1270`).
  - Stock Fire Base: `ContainMax 4`, `ImmuneToClearBuildingAttacks Yes`. 1,777 garrisonable civilian placements sit on 61 of 64 maps.
- **Tech buildings on the 64 maps (406):**
  - Oil Derrick 282 on 55 maps (`autoDeposit`);
  - Artillery Platform 46 (a weapon and AI);
  - Reinforcement Pad 29 (`periodicSpawn`);
  - Oil Refinery 28 (`upgrade.costModifier`);
  - Repair Bay 14 and Hospital 7 (`autoHeal`, already ported).

  All carry `techBuilding` and most `death.keep`. Capture is a `specialAbility` (Ranger, Red Guard, Black Lotus) behind `Upgrade_InfantryCaptureBuilding`.
- **Other map objects:** `death.crushed` 367 civilian cars, `structureTopple` 60, `structureCollapse` 42, `float` 4 boats, `fireWeapon.whenDamaged` 2 (chemical bunker and factory), `ai.railroad` 5 trains.
- **Drones:** created by `upgrade.spawn` → OCL `createObject`. The OCL tells any `SlavedUpdate` on the new object who its master is (`ObjectCreationList.cpp:1009–1017`, `SlavedUpdate::onEnslave`). The same hook serves `SpawnBehavior` (`SpawnBehavior.cpp:664`).
- **Stealth configs are already mapped in `gen.rules/3`** (M6-D3 "mapped now"). Examples: Pathfinder `innateStealth`, forbidden while `moving`; Stealth Fighter, delay 1,500 ms, forbidden while firing; Dozer `stealthDetector` with `extraRequiredKindOf mine`, which is how dozers find mines. The M6 component honours innate stealth only; detectors are inert (`vision/stealth.ts:1–9`).
- **Damage types the closure uses that the sim reports but does not apply:** `subdualVehicle`, `subdualBuilding`, `subdualMissile`, `killGarrisoned`, `status` (Avenger `FAERIE_FIRE`), `disarm`, `poison`, `hazardCleanup`, `surrender`, `deploy` (`combat/damage.ts:12–17`, `body.ts:212`).
- **Weapon keys still unmapped in the closure's 114 weapons:** `FireOCL` 12, `LaserName` 10 (skin), `ProjectileDetonationOCL` 10, `ProjectileStreamName` 6, `HistoricBonus*` 4, `AllowAttackGarrisonedBldgs` 3, `MissileCallsOnDie` 2, `DamageStatusType` 1, `CapableOfFollowingWaypoints` 1, `ContinueAttackRange` 1.
- **Overlays:** `^N` in `targets.schema` is an exact major (`overlayTargets.ts:30`). The committed overlays and fixtures say `^3`, and so do the panel and presets defaults (`client/src/tuning/model.ts:56`, `presets.ts:84`). A `gen.rules/4` pack would refuse them all `targets-mismatch` unless phase 0 widens them (P0 step 7). Scenario `ruleset.schema` `^N` means "at least N" in the CLI (`cli/scenario.ts:194–195`), so the 41 zh scenarios keep running.

---

## 4. Inventory: module types to build, with owners

Status: **none** = no factory in `realParts` (registered list from the real content: 78 types plus `ai.basic`, `ai.transport`, `ai.jet` in `core/sim.ts`); **partial** = registered or built, missing the part named. Users: objects in the eight sides' closure, plus map-placed objects where noted. Size by the M2 LOC rule; owner is the package.

| Engine type (EA module) | Status | Users | Size | Owner |
|---|---|---|---|---|
| power framework (`SpecialPowerModule` base, timers, command, availability) | none | 43 templates | 3 (P0) + 3 (A) | P0 → A |
| `power.spawn` (OCLSpecialPower; `CreateLocation`, `UpgradeOCL`, `OCLAdjustPositionToPassable`) | none | 20 | M 1 | A |
| `power.ability` (SpecialAbility) | none | 49 | S 0.5 | A |
| `power.cashHack`, `power.spyVision`, `power.cleanupArea` | none | 4 / 4 / 5 | M + M + S | A |
| `onCreate.specialPower`, `death.powerCompletion`, `upgrade.unpausePower` hookup | none / none / registered | 8 / 10 / 12 | S + S + S | A |
| OCL `deliverPayload` step + `ai.deliverPayload` (DeliverPayloadAIUpdate) | none | 45 OCLs, 9 aircraft | 1 + XL 5 | A |
| `container.parachute` | none | 3 | L 2 | A |
| `particleUplinkCannon` | none | 4 | XL 5 | A |
| `neutronMissile`, `slowDeath.neutronMissile`, `neutronBlast`, `missileLauncherBuilding` | none | 1 / 1 / 2 / 4 | L + L + M + M | A |
| `spectreGunship` + `spectreGunshipDeployment` | none | 4 + 4 | XL 5 + M 1 | A (A2) |
| `emp`, `leafletDrop` | none | 2 / 1 | L + L | A (A2) |
| `weaponBonus` (Frenzy markers), `smartBombTargetHoming` (MOAB), `bunkerBuster` | none | 3 / 1 / 1 | M + M + M | A |
| `stealth` (granted by upgrade, power or rider; reveal and the attack-me order; opacity) | partial (innate only) | 134 | 3 | B |
| `stealthDetector`, `dynamicShroudClearingRange`, `upgrade.stealth` | none | 46 / 2 / 1 | L + M + S | B |
| `container.garrison` (+ `body.hive`, clear-building weapons, `AllowAttackGarrisonedBldgs`) | none | 8 sides + 1,777 map placements | XL 5 + M + M | B |
| civilian: `structureCollapse`, `structureTopple`, `death.keep`, `death.crushed`, `float`, `fireWeapon.whenDamaged` | none | map only | L + L + S + M + M + M | B |
| tech: `techBuilding`, `autoDeposit`, `upgrade.costModifier`, `periodicSpawn` (also the Supply Drop Zone) | none | 406 placements + 4 | M ×4 | B |
| `battlePlan` + player bonuses, `spyVision` (update) | none | 4 / 8 | XL 5 + M | B |
| `generateMinefield`, `minefield`, mine clearing (`disarm`, `usesMineClearingWeaponSet`) | none | 49 / 3 | L + L + M | B |
| `specialAbility` (capture, TNT, timed and remote charges, laser-guided missiles, Black Lotus hacks, Hacker disable, Helix bombs) + `stickyBomb` | none | 33 + 3 | XL 5 + M | C |
| `commandButtonHunt` | none | 28 | L 2 | C |
| `slaved` + `spawn` slave modes (replace delay, reclaim orphans, initial burst, budding, aggregate health) | none / partial (one-shot) | 5 drones | L 2 + 3 | C |
| `pointDefenseLaser` | none | 12 | L 2 | C |
| `ai.deployStyle`, `ai.assaultTransport`, `ai.chinook` combat drop (`combatDrop`, rappel) | none / none / partial | 7 / 5 / 1 | L + L + L | C |
| `death.ejectPilot`, `pilotFindVehicle` | none | 30 / 1 | M + M | C |
| `poisoned`, `cleanupHazard` (+ `poison`, `hazardCleanup` damage) | none | 33 / 5 | M + M | C |
| `projectileStream`, `firestormDynamicGeometryInfo`, `ai.wander` (Dragon fire wall) | none | 3 / 2 / 3 | M + M + S | C |
| `ai.hackInternet`, `container.internetHack` | none | 4 / 4 | L + S | C |
| `onCreate.preorder` | none | 8 | S | C |
| subdual and disable (`body.active`, the ECM, Microwave, `subdualMissile`), `status` faerie fire, the `surrender` and `deploy` types | partial | ECM, Microwave, Avenger, Patriot (SupW) | 1.5 + 1 | C |
| weapon keys: `HistoricBonus*`, `ContinueAttackRange`, `MissileCallsOnDie`, `CapableOfFollowingWaypoints`, `FireOCL`/`ProjectileDetonationOCL` (unmapped in v3 [verified: no weapon field carries them]) | partial | 114 weapons | 2 | C (sim), D (mapping) |

Sum of the module rows ≈ 107; framework, importer, AI, client and scenarios bring it to ≈ 162 (section 12). Unchanged and out: `ai.railroad`, bridges (M3b), the GLA-only types.

---

## 5. Design by system

### 5.1 Sciences, rank and promotions (P0 kernel; D client and AI)

- **Already there (M5):** rank, skill points and purchase points (`player/economy.ts:153–231`).
- **P0 adds:**
  - the command `purchaseScience { player, science }`. It is accepted when the science is not owned, the player has `purchaseCost` points, every prerequisite is owned, and the science is `grantable` or purchasable (port `isCapableOfPurchasingScience`). Refusals are `alreadyOwned`, `noPurchasePoints` and `prerequisites`.
  - `addScience` calls `powers.onScienceGranted(player, science)`, which wakes every module whose `requiredScience` matches and sets it ready now (3.2).
  - the event `sciencePurchased`.
  - the button verdicts in `commands/availability.ts`: a `purchaseScience` button is hidden unless the player's rank reaches its set (sets 1, 3, 5 ↔ the faction's `PurchaseScienceCommandSetRank1/3/8`, a faction native field in v4).
- Science-gated units (Paladin, Pathfinder, Stealth Fighter, Nuke Cannon) already pass through `ProductionPrerequisite` science checks (`availability.ts:90–95`).

### 5.2 Special-power framework (P0 kernel, A modules)

**Content.** `SimContent.specialPowers: Map<string, SpecialPowerDef>`:

```ts
interface SpecialPowerDef {
  id; power: string;
  reloadTicks: number;
  requiredScience: string | null;
  publicTimer: boolean;
  sharedSynced: boolean;
  detectionTicks: number;
  viewObjectTicks: number;
  viewObjectRange: number;
  radiusCursorRadius: number;
  shortcut: boolean;
}
```

The importer moves `RadiusCursorRadius`, `ViewObject*` and `ShortcutPower` out of `unmapped` and out of the skin (D).

**Kernel** (`power/kernel.ts`, P0, real code). Per-object power modules register a `PowerSlot` with:
- `def`, `availableTick`, `pausedCount`, `pausedOnTick`;
- `isReady()`, `percentReady()`, `readyTick()`, `pause(on)`, `startRecharge()`, `onScienceGranted()`;
- `initiate(target: { obj?; pos?; yaw? }, source: 'player' | 'ai' | 'script')`.

`world.powers` holds the per-player shared-synced table (the `reset`, `getOrStart` and `express` operations of `Player.cpp:3293–3366`) and the lookups `modulesOf(player, power)`, `mostReady(player, power)` (for shortcuts) and `publicTimers()`. The behaviour is EA's constructor, recharge, pause and science rules, word for word (3.2). Hashed: each slot's ticks and pause state, and the shared table in player and power order.

**Commands** (P0):
- `specialPower { player, objects, power, target?, pos?, yaw? }` fires a power from the selected objects (EA `doSpecialPower*`);
- `specialPowerShortcut { player, power, target?, pos? }` fires from the most ready module the player owns.

Both are validated by `availability.ts`, which checks:
- the command option's target kind (pos, enemy, neutral or ally object);
- `needSpecialPowerScience`;
- readiness;
- a live, not-under-construction, not-disabled source.

Refusals: `notReady`, `noScience`, `invalidTarget`, `sourceDisabled`. On success the kernel calls the slot's `initiate`. The module type (A, B or C) does the effect, and the kernel `startRecharge`s as EA does at `SpecialPowerModule.cpp:481`. Events: `specialPowerFired { player, power, source, target? }`, `specialPowerReady { player, power, source }` (emitted when readiness flips, once).

**Module types (A):**
- `power.spawn` runs the OCL at the target (`UpgradeOCL` when its upgrade is owned; `CreateLocation` is the target, the source or the map edge, `OCLAdjustPositionToPassable`). Most OCLs use the new `deliverPayload` step.
- `power.ability` hands the target to the object's `specialAbility`, `particleUplinkCannon`, `spectreGunship` or `battlePlan` update through a new `specialPowerUpdate` slot (`UpdateModuleStartsAttack`).
- `power.cashHack` steals money from the target supply centre (`MoneyAmount` and `UpgradeMoneyAmount` per science level).
- `power.spyVision` reveals the enemy's sight for `BaseDuration` plus the bonus per captured building, capped at `MaxDuration`.
- `power.cleanupArea` moves the ambulance to the target and cleans the area.
- `onCreate.specialPower` registers a power that starts with the object.
- `death.powerCompletion` tells the power its delivery has ended.

**Airborne delivery (A).**
- The OCL step `deliverPayload` (D maps every key; A runs it) creates `FormationSize` transports at the map edge toward the target. With `StartAtPreferredHeight` and `StartAtMaxSpeed` they get a `deliverPayload` AI.
- `ai.deliverPayload` ports `DeliverPayloadAIUpdate.cpp` (1,246 LOC): approach, `DeliveryDistance`, the drops (`Payload n`, `PutInContainer`, `DropDelay`, `DropOffset`, `ParachuteDirectly`), `FireWeapon` with weapon convergence, the A-10's strafe and dive, `MaxAttempts` and exit.
- `container.parachute` lets riders down with `ParachuteOpenDist` and the pitch and roll limits, and frees them on landing.
- The aircraft use the jet locomotors (in flight work).

### 5.3 Superweapons and their countdown (A; client D)

- **Particle Cannon** (`ParticleUplinkCannonUpdate.cpp`, 1,474 LOC), as a state machine:
  - charge 5,000 ms, antenna raise 4,667 ms, ready delay 2,000 ms;
  - fires for 10,000 ms in 40 pulses at 400 damage per second (`PARTICLE_BEAM`, radius scalar 3.4);
  - the beam takes 2,500 ms to arrive and grows wide over 2,000 ms;
  - the swath of death runs 200 long and 50 wide;
  - manual drive is the player's steer command;
  - the beam reveals within 50.
- **Neutron missile:**
  - `missileLauncherBuilding` (door open, wait, close);
  - `neutronMissile` (launch, turn, dive from directly above);
  - `slowDeath.neutronMissile` (three blasts with inner and outer radius, max and min damage, topple and push);
  - `neutronBlast` (Nuke Cannon shells: radius, airborne, allies).
- **Lazr variant:** the `Lazr_` particle cannon is the same type with its own data.

**Countdown (client).** The snapshot player block carries `powers[]` for the viewer, plus the public-timer modules of every player: `{ player, power, source, readyTick, paused }`. EA shows enemy superweapon timers through `TheInGameUI->addSuperweapon` for public timers on structures (`SpecialPowerModule.cpp:131–144`). The client draws the timer list. Hashing is unaffected: the snapshot only reads.

### 5.4 Stealth and detection (B)

The M6 hook stays: `vision.sightOf` hides `stealthed` objects without `detected` from non-allies (`vision/stealth.ts`). B completes `stealth`:
- `grantedBySpecialPower`, `upgrade.stealth` and `TriggeredBy` (the Stealth Comanche);
- rider stealth (the Listening Outpost and the Troop Crawler's riders);
- `moveThresholdSpeed`, `revealDistanceFromTarget`, `orderIdleEnemiesToAttackMeUponReveal`;
- the `detected` lifetime;
- `friendlyOpacityMin/Max` and the pulse, written to the snapshot's `stealthOpacity` (presentation, not hashed beyond the status bits).

`stealthDetector` scans every `detectionRateMs` within `detectionRange`, or the vision range when that is 0. It sets `detected` for one scan period plus `DetectionTime` and honours `extraRequiredKindOf` / `extraForbiddenKindOf` (dozers detect mines) and the garrison and containment flags. Battle plans give the Strategy Center detection under S&D, and the spy satellite ping uses `dynamicShroudClearingRange` (grow and shrink timing). Garrison-aware vision: occupants of a garrison look out, the rule `Object.cpp:4955–4960` already notes.

### 5.5 Garrisons and civilian buildings (B; AI D)

- **`container.garrison`** is ported from `GarrisonContain.cpp` on top of `contain/open.ts`:
  - fire points from `FIREPOINT` bones per damage state (the importer reads them, as M5-D2 does for dock bones);
  - occupants placed at the point nearest their target;
  - occupants fire through the building with their own weapons;
  - healing;
  - the evacuation on sale or death (`removeAllContained`);
  - `ImmuneToClearBuildingAttacks`;
  - the apparent controlling player for the radar, the minimap and colour.
- **`body.hive`** sends damage of listed types to the slaves (the Fire Base).
- **Clearing weapons:** weapons of `killGarrisoned` type (Microwave) kill occupants. `AllowAttackGarrisonedBldgs` lets a unit target a garrisoned neutral building, which ordinary acquisition treats as an enemy of whoever is inside.
- **Civilian structures** stay player-0 neutral. Garrisoning one does not change its owner; its *apparent* owner is shown.
- **Named map objects:** placements keep `name`, and `World.named(name)` returns the live object. P0 adds it, because `NAMED_NOT_DESTROYED` and `TEAM_ENTER_NAMED` need it.
- **Civilian modules:** `structureCollapse` (sinks and kills occupants), `structureTopple`, `death.keep` (the object stays as rubble), `death.crushed` (cars), `float` and `fireWeapon.whenDamaged`. Without them map objects die wrongly or never.

### 5.6 Tech buildings and capture (B and C; owner kernel P0)

**Owner change** (`World.changeOwner(obj, player, reason)`, P0, real). It mirrors EA `Object::setTeam` / `defect`:
- moves power and radar contributions and production queues (refund rule [unverified: port from `Object::setTeam`]);
- moves vision lookers and AI team membership;
- empties a garrison to the old owner;
- emits `ownerChanged { id, from, to, reason }`.

Capture (C's `specialAbility` capture modes) and B's tech buildings both call it.

**Tech buildings (B):**
- `techBuilding` marks a building capturable and reverts it to neutral when it dies or is emptied;
- `autoDeposit` pays a capture bonus, then money every period (the Oil Derrick);
- `upgrade.costModifier` gives a cost percentage for kinds (the Oil Refinery);
- `periodicSpawn` (`OCLUpdate`) runs an OCL every min..max delay (the Reinforcement Pad, the Supply Drop Zone cargo plane).
- The Hospital and Repair Bay already work (`autoHeal`). The Artillery Platform has a weapon and AI that start working once it is owned.

### 5.7 Mines (B)

- `generateMinefield` places `MineName` objects around the footprint (`SmartBorder`, `AlwaysCircular`, the upgraded mine). It runs on upgrade (`Upgrade_ChinaMines`, `Upgrade_ChinaEMPMines`) or on death.
- `minefield` covers detonation, `DetonatedBy` relations, the virtual mine count, regeneration, and the decay after the creator dies.
- Mines are stealthed through `stealth` and found by detectors.
- Mine clearing: a dozer's `usesMineClearingWeaponSet` command switches it to its mine-clearing weapon set, which deals `disarm` damage.
- Cluster mines are an OCL power (A's `power.spawn`) that creates `minefield` objects.

### 5.8 Drones and the slave framework (C; M8 builds on it)

- `slaved` is a general component: guard, attack, scout and repair ranges with their wander ranges, staying on the master's layer, repair rate and welding times, and the range bonus near the target. It ports `SlavedUpdate.cpp` (807 LOC), including `onEnslave`.
- The OCL runtime calls `enslave` on any created object with a `slaved` slot. This is a seam in `ocl/runtime.ts`; P0 adds the call and a stub. It is the `ObjectCreationList.cpp:1009–1017` rule, so upgrade drones and `spawn` share one path.
- `spawn` gains every mode: `SpawnReplaceDelay`, `CanReclaimOrphans`, `InitialBurst`, `ExitByBudding`, `AggregateHealth` and free will.
- The spec states the capability M8 needs: a count changed by upgrade, as an additive config with a test. `docs/units/drone-operator.md` row "new component capability" becomes a `spawnCountUpgrade` field, inert on stock data.
- Drones die with the master when `SpawnedRequireSpawner` is set. `pointDefenseLaser` (C) shoots projectiles of the target types.

### 5.9 Strategy Center battle plans (B)

`battlePlan` is a state machine (idle → unpack → active ↔ pack) driven by `power.ability` (`changeBattlePlans` with plan options 1–3 from the command's `optionOne`–`optionThree`). The plan is held in `PlayerBattlePlans` (B's service): counts per plan, valid and invalid member kinds, the bonus application on change and on creation, the paralyse of members on change, and the Strategy Center's own bonuses. Bonuses go through existing hooks:
- the weapon bonus conditions (`gameData.weaponBonuses` already carries `battlePlanBombardment`, `battlePlanHoldTheLine` and `battlePlanSearchAndDestroy` [verified]);
- an armour damage scalar on the body;
- a vision range scalar read by vision. Vision reads the template on every update, so a scalar on the object is picked up.

### 5.10 Remaining unit behaviours (C)

- **`specialAbility`** (`SpecialAbilityUpdate.cpp`, 2,078 LOC): approach to `StartAbilityRange`, unpack, prep, the effect by mode, pack, and flee. Modes: capture building (via `changeOwner`, with the XP award), TNT and timed or remote charges (`stickyBomb` objects attached to the target), laser-guided missiles (a weapon set switch), the Black Lotus vehicle disable (`disabled: hacked`), the cash steal, the Hacker's building disable, and the Helix napalm and nuke bombs. Special objects persist per `SpecialObjectsPersistent` and `MaxSpecialObjects`.
- **`commandButtonHunt`**: hunt with a command button (Burton, Black Lotus, the ECM), which the AI's `TEAM_HUNT_WITH_COMMAND_BUTTON` uses.
- **`ai.deployStyle`**: pack and unpack around firing; the Sentry Drone and the Nuke Cannon.
- **`ai.assaultTransport`**: the Troop Crawler sends members out, heals them in, and recalls them.
- **Combat Chinook (`AFG_`)**: the `combatDrop` command and rappel (`RappelSpeed`, `MinDropHeight`, ropes in the skin).
- **`death.ejectPilot` + `pilotFindVehicle`**: veteran pilots from destroyed USA vehicles walk to an empty vehicle.
- **`poisoned` + `cleanupHazard`**: poison damage over time; the Biohazard Tech and ambulance clear toxins.
- **`projectileStream` + `firestormDynamicGeometryInfo` + `ai.wander`**: the Dragon's flame, the black napalm firestorm and the fire wall.
- **`ai.hackInternet` + `container.internetHack`**: hackers inside the Internet Center earn money per level.
- **`onCreate.preorder`.**
- **Subdual:** a `body.active` past its `subdualDamageCap` becomes disabled (`subdued`, `emp`, `hacked` by type) and heals at `subdualHealRate`. `status` damage sets faerie fire, a weapon bonus condition for attackers.
- **The weapon keys of 3.4.**

### 5.11 Live content (M7 registry)

Every new component config and the two new kinds stay `restart` by default; the registry is a whitelist and a missing row is refused. Two rows are added, each with a pickup test:
- `specialPowers.reloadTicks`: **live**, read at the next `startRecharge` (A);
- `sciences.purchaseCost`: **live**, read at the next purchase (P0).

The M7 panel's catalogue lists only the kinds it shows today, so nothing changes there. Its catalogue test checks itself against the registry and keeps passing.

---

## 6. Ruleset and data: `gen.rules/4` (D, types in P0)

1. **Kinds:** `specialPowers` gains native fields (5.2), out of `unmapped` and the skin. `factions` gains `purchaseScienceSets: { rank: 1 | 3 | 5; commandSet }[]` and `powerShortcutSet`.
2. **OCL step `deliverPayload`:** every key of the nugget (transport, formation, weapon convergence, start height and speed, max attempts, drop offset and delay, payload with count, put-in-container, parachute directly, pre-open distance, delivery distance, fire weapon, the strafe and dive keys, the visible payload keys). The decal and the visible-sub-object keys go to the skin.
3. **Mappers for every type in section 4,** each with a literal test on a hand-written block. The `FIREPOINT` bones per damage state go into `container.garrison` (bones from the W3D, as M5-D2). The weapon keys of 3.4 are mapped too.
4. **Maps (`gen.map/2`):** placements keep `name`. The map's player list carries the civilian player name, so neutral ownership stays explicit.
5. **`migrate-rules --to 4`** (`rules/migrateV4.ts`) re-runs the new mappers over the `unmapped` rows, as M6 did for v3. It equals a fresh import byte for byte, and without `--data` the bones are absent with a warning.
6. **Overlays:** `migrateOverlay`'s `MOVED_PATHS` seam gets a v3 → v4 entry with no moved paths. A `^3` overlay is read as `^3 || ^4`, and the writers default to `>=3` (P0 step 7).
7. **The roster:** `content/rosters/zh-usa-china-m6b.json` lists the 223 objects, 46 upgrades, 58 sciences and 43 powers of the eight sides. It is generated by `scripts/make-roster.mjs` from a pack, ids only. The roster filter stays as the mechanism that keeps GLA out of the setup and the AI. The M6 `zh-core-m6.json` stays for the M6 scenarios.

`docs/formats/ruleset.md` v4, `maps.md` v2, `overlay.md` (the v4 targets note).

---

## 7. Client (D; designer-reviewed)

All of it reads the sim's answers, so a stub sim keeps the UI honest:
- **Setup:** the side list becomes the eight sides by faction label. The sides come from the content's playable factions within the roster (`packages/client/src/ui/skirmishSetup.ts`, `apps/game/src/ui/setupScreen.ts:81`).
- **General promotion panel:** the rank and the skill-point bar. Purchase buttons are laid out by the faction's rank-1, rank-3 and rank-5 sets with the real cameos, and their state comes from `availability` (owned, available, locked, no points). A promotion toast plays on `rankChanged`.
- **Power buttons:** in the control bar for selected objects (`specialPower` commands) and in a shortcut bar (the faction's `powerShortcutSet`, ten slots). Each shows readiness from `percentReady` and a "Ready" flash on `specialPowerReady`.
- **Targeting:** cursor modes by the command option (pos, enemy, ally or neutral object). A range ring drawn at `radiusCursorRadius` follows the cursor, and invalid targets are red, with the verdict from `availability`.
- **Superweapon timers:** the public-timer list (own and enemy) with mm:ss to ready.
- **Stealth:** a shimmer for friendly stealthed objects at `stealthOpacity`, and a detected outline for enemy stealthed but detected objects (these reach the client only when detected).
- **Garrisons:** a pip row of occupants over the building (count / max), the apparent-owner colour, and exit and evacuate buttons.
- **Battle plans:** the three plan buttons, and the active plan badge on the HUD.
- **Effects stand-ins:** the particle beam and laser lines (a line between the points the sim posts), the nuke flash, and paradrop parachutes. The look pass replaces them later; until then they make the walkthrough legible.

---

## 8. AI completion (D, last)

- **Kinds that become real:**
  - `skirmishFireSpecialPowerAtMostCost` (3.3, with both quirks ported);
  - `specialPowerReady` (any owned module ready);
  - `teamEnterNamed` (an `enter` on `World.named`);
  - `teamGarrisonNearestBuilding`;
  - `teamCaptureNearestUnownedFactionUnit` and the condition `unownedFactionUnitExists` (tech buildings in range);
  - `techBuildingWithinDistance`;
  - `teamUseCommandButtonAbility` and `teamPartialUseCommandButton` (issue the button's command through availability);
  - `teamHuntWithCommandButton` (C's `commandButtonHunt`);
  - `teamLoadTransports`, `teamExitAll`, `teamSetAttitude`;
  - `unitHealth`;
  - the four remaining ledger kinds (3.3).
- **Skill sets:** `doUpgradesAndSkills` picks a set once (`ctx.rng`), then issues `purchaseScience` for each science it can afford in order.
- The AI's victim and value queries read the apparent owner of garrisoned buildings. Everything stays a command (M6-D2); the purity proxy and command-replay tests cover the new kinds.

---

## 9. Phase-0 contracts

1. **Step 0:** the locomotor work is in `main`, and every synthetic and zh scenario passes on a fresh v3 pack.
2. **`contracts.ts`:**
   - `SpecialPowerDef`, `SimContent.specialPowers`;
   - `PowerService` and `PowerSlot` (5.2);
   - the commands `purchaseScience`, `specialPower`, `specialPowerShortcut`, `combatDrop`, `hackInternet`, `battlePlan`;
   - the rejections `notReady`, `noScience`, `noPurchasePoints`, `invalidTarget`, `sourceDisabled`;
   - the events `specialPowerFired`, `specialPowerReady`, `sciencePurchased`, `ownerChanged`, `garrisoned`, `stealthRevealed`, `detected`, `mineDetonated`, `battlePlanChanged`, `payloadDelivered`;
   - the statuses `faerieFire`, `paralyzed` (as a disabled type, which exists), `garrisoned`, `mineArmed`;
   - `World.named`, `World.changeOwner`;
   - the slots `specialPowerUpdate`, `slaved`, `garrison`.
3. **Real code, not stubs:**
   - the power kernel: timers, the shared table, pause, science wake, the two command handlers calling `slot.initiate`, availability verdicts, and the hash;
   - `purchaseScience`;
   - `changeOwner`;
   - named map objects;
   - the OCL `enslave` seam (calls a no-op until C);
   - the OCL `deliverPayload` dispatch (calls A's stub).

   Every module type of section 4 is registered as a stub factory with its owner in the header, inert and reported once, as M6's phase 0 did.
4. **Content and packs:**
   - `gen.rules/4` types and descriptors for every new config (D refines with a note);
   - `gen.map/2` (`name`, civilian player);
   - `gen.scenario/4`, which adds checks for `power { player, power, ready | readyAtTick | fired }`, `science { player, owns }`, `rank`, `owner { ref, is, atTick }`, `garrison { ref, count }` and `stealth { viewer, ref, is }`, plus named-object refs `@name`. Every check kind gets a failing case in the runner tests;
   - the converters.
5. **Snapshot v4:** the player block gains `rank`, `skillPoints`, `purchasePoints`, `sciences`, `powers[]` and `publicTimers[]`; objects gain `garrison u8` and a `detected` flag. Ghost and viewer rules are unchanged.
6. **`fixture:m6b`** (synthetic, literal values):
   - two command centres sharing a synced power;
   - a garrisonable building with three fire points;
   - a stealthed infantry and a detector;
   - a drone master with an upgrade that spawns two slaves;
   - a mine-generating structure;
   - a tech building;
   - a strategy centre;
   - a payload aircraft OCL;
   - a fixture AI plan with one power, one skill set and one garrison order.
7. **Roster and overlays:** `scripts/make-roster.mjs` and `content/rosters/zh-usa-china-m6b.json`; the eight-side setup in the CLI and worker; the overlay widening (6.6), with the committed overlays and the panel and Forge-bridge defaults set to `>=3`. A Forge-bridge minor version bump is noted; it goes to the Forge branch only (M7-S2).
8. **Hashes:** one planned re-record (power slots, the shared table, and the new player and object state join the world hash). Every outcome expectation passes unchanged first.
9. **Docs:** this plan as `docs/plans/milestone-6b.md`; ADRs for section 14; stub spec pages.

---

## 10. Gate scenarios and evidence

Every expected number in a zh scenario comes from the INI through `iniOracle.ts` (extended in P0 with special-power, science, OCL-payload and garrison readers that share no code with the importer). The description states the arithmetic, as `make-m6-c-zh-scenarios.mjs` does. A generator per package writes them: `scripts/make-m6b-{a,b,c,d}-scenarios.mjs`.

**Every power (A, B or C by module; 43 templates).**
- Generated per template, `zh/m6b-power-<id>`:
  - the source is built and the science bought, so `power ready` lands at the purchase tick (science-gated) or at build complete + `reloadTicks` (structures that are not shared-synced, e.g. Particle Cannon 7,200 = 240,000 ms × 30 / 1,000);
  - the power fires at a target and is refused `notReady` one tick later;
  - it is ready again exactly `reloadTicks` after firing;
  - its effect lands as the data says.
- Hand-written for the effect, each with its arithmetic:

| Scenario | Expectation (from data) |
|---|---|
| `zh/m6b-a-shared-timer` | two USA command centres, A-10 bought at T: both ready at T; firing one makes both ready at T + 7,200 |
| `zh/m6b-a-a10` | 1 A-10 enters from the edge, makes its drops at `DeliveryDistance 450` with `DropDelay 500` = 15 ticks, and the target takes the missiles' damage after armour; `death.powerCompletion` fires once |
| `zh/m6b-a-paradrop` | 5 Rangers land within `MaxAttempts` passes, each off a parachute, all owned by the caster |
| `zh/m6b-a-daisy-cutter`, `-carpet-bomb`, `-napalm-strike`, `-artillery-barrage`, `-emp-pulse` (disabled `emp` for the data duration), `-leaflet-drop` (disabled for `DisabledDuration` within `AffectRadius`), `-frenzy` (weapon bonus inside `BonusRange` for `BonusDuration`), `-spy-satellite` (cells clear then shrink on the `dynamicShroudClearingRange` timings), `-cia-intelligence`, `-cash-hack` (money moved = `MoneyAmount` at science level 1, 2, 3), `-emergency-repair` | each one's effect and window from its blocks |
| `zh/m6b-a-particle-cannon` | ready 7,200 after completion; after firing, the beam strikes at fire + charge + antenna + delay + travel; 40 pulses at 100 each (400 per second × 10 s ÷ 40) on a structure, after its armour; a target outside the swath is untouched |
| `zh/m6b-a-neutron-missile` | ready 10,800 after completion; doors open, launch, impact; the three blast rings' max and min damage at their radii |
| `zh/m6b-a-spectre` | orbit at `GunshipOrbitRadius`, howitzer every `HowitzerFiringRate`, ends after `OrbitTime` |
| `zh/m6b-c-capture` | a Ranger with `Upgrade_InfantryCaptureBuilding` captures an Oil Derrick in prep time; `ownerChanged`; the capture bonus, then a deposit every period |
| `zh/m6b-c-tnt`, `-burton-charges`, `-black-lotus-*` (3), `-hacker-disable`, `-helix-bombs`, `-laser-guided` | per mode |

**Systems.**

| Scenario | Expectation |
|---|---|
| `zh/m6b-d-science-purchase` | at rank 1 one point; rank 3 at 1,500 skill points gives one more; a rank-3 science is refused until then (`prerequisites`), then bought (`sciencePurchased`); a second buy with 0 points is refused `noPurchasePoints` |
| `zh/m6b-d-paladin-unlock` | a War Factory hides the Paladin until `SCIENCE_PaladinTank` is owned |
| `zh/m6b-b-stealth` | the Pathfinder is hidden from the enemy while still and visible while moving; a detector within range makes it `detected` for the scan period; a Stealth Fighter is stealthed 45 ticks (1,500 ms) after its last shot |
| `zh/m6b-b-garrison` | 4 Rangers enter a Fire Base (`ContainMax 4`, a fifth is refused); they fire from the fire points; a Microwave clears an enemy-garrisoned civilian building (`killGarrisoned`), the Fire Base is immune |
| `zh/m6b-b-civilian-collapse` | a garrisoned collapsing building kills its occupants when destroyed; a toppling tower falls in the attack direction |
| `zh/m6b-b-tech-buildings` | Oil Derrick capture bonus and period; Refinery cost modifier on the next unit; Reinforcement Pad spawn window; Artillery Platform fires once owned |
| `zh/m6b-b-mines` | `Upgrade_ChinaMines` places the data's count around a barracks; an enemy tank detonates one (`mineDetonated`, damage after armour); a dozer finds and disarms mines; regeneration while the creator lives |
| `zh/m6b-b-battle-plans` | Hold the Line: a member takes 0.9 × damage; changing plan paralyses members 150 ticks; S&D raises sight 1.2× and the centre 2.0× with detection; a unit trained during a plan has the bonus |
| `zh/m6b-c-drones` | a Crusader with Battle Drone and Scout Drone upgrades has its slaves within guard range; they attack its target; they die with it |
| `zh/m6b-c-point-defense` | an Avenger shoots down the data's projectile types within `ScanRange` |
| `zh/m6b-c-deploy`, `-troop-crawler`, `-combat-chinook`, `-pilot-eject`, `-poison-cleanup`, `-dragon`, `-hackers`, `-ecm-subdual` | per module, from its block |

**AI.**
- `zh/m6b-ai-power-at-most-cost` (fixture twin first): the Hard AI fires a ready power at the grid cell of greatest enemy value. The expected cell is computed from the placed objects and the grid rule, quirks included, with the RNG direction pinned by the seed.
- `zh/m6b-ai-garrison`: Tournament Desert or another of the 32 named-garrison maps; the AI's garrison team enters `Player1 Garrison1` (`garrisoned` event, `NAMED_NOT_DESTROYED` true).
- `zh/m6b-ai-skillset`: the sciences bought are a prefix of one of the side's skill sets, in order.
- **16 general pairings,** `zh/m6b-ai-<usa-side>-vs-<china-side>`, Normal against Normal, up to 72,000 ticks:
  - determinism: Node twice, and the first 18,000 ticks in Chrome for two of the pairings;
  - command replay with controllers off;
  - both sides buy at least one science, fire at least one power by tick 54,000, and launch at least 2 waves;
  - no `aiUnsupported` from a supported kind; no component throws; no `unportedComponent` for a type in section 4;
  - `gameOver` before 72,000 is a behavioural bound, recorded once with a reason.
- Tick budget: mean and p95 per tick recorded for each pairing (target: mean ≤ 4 ms, p95 ≤ 12 ms as M6 [unverified with the full roster]).

**Browser gate (phase 2, Agent Brave, port 7120–7139).**
1. The setup screen lists the eight sides.
2. The Air Force General against a Medium Nuke General AI on Tournament Desert:
   - build to rank 3 with `debug.addSkillPoints` and buy A-10 and Spectre;
   - fire the A-10 with its targeting ring;
   - watch the shared timer and the shortcut bar;
   - see the enemy Nuclear Missile Launcher's public timer;
   - garrison Rangers in a civilian building, with pips;
   - detect a stealthed unit;
   - use the Strategy Center plans;
   - capture an Oil Derrick and watch the money tick.
3. `?autopilot=hard` plays to `gameOver`.
4. Laser vs Tank and Superweapon vs Infantry, five minutes each with autopilot, with screenshots.
5. The recorded command log replays headless to the same hash.
6. Console clean, tabs closed. solar.io then plays for the feel check.

**Acceptance criteria (gate):**
1. `npm run scenario -- packages/sim/scenarios/synthetic` passes every scenario (M4–M6b).
2. `GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS"` passes every zh scenario, including the 16 pairings.
3. `threat-command import --profile stock` writes `gen.rules/4` with 0 unaccounted and 0 unresolved, and none of section 4's types has an empty config on the closure. `migrate-rules --to 4 --data` equals a fresh import.
4. A runtime census: the 16 pairings plus a scripted spawn-every-closure-object scenario emit 0 `unportedComponent` events for the 397 closure objects. The 10 map-only types are covered by spawning all 64 maps' placements.
5. Every new component has `docs/components/<name>.md` with vectors a test reads, and each package's named mutations fail their tests (section 11).
6. The browser walkthrough is done with screenshots, and the Chrome hashes equal headless.

---

## 11. Mutations that must make named tests fail

| # | Owner | Mutation | Must fail |
|---|---|---|---|
| 1 | P0 | A shared-synced power recharges per module | `m6b-a-shared-timer` (second centre still ready) |
| 2 | P0 | A purchased science's power is not made ready at once | `m6b-power-*` science-gated ready tick |
| 3 | P0 | Pause does not shift the ready tick | kernel vector (paused 300 ticks → ready 300 later) |
| 4 | P0 | Purchase ignores prerequisites | `m6b-d-science-purchase` refusal |
| 5 | P0 | `changeOwner` leaves the power contribution with the old owner | owner vector (power totals) |
| 6 | A | `power.spawn` ignores `UpgradeOCL` | power vector with the upgrade owned |
| 7 | A | A payload aircraft drops at the edge instead of `DeliveryDistance` | `m6b-a-a10` drop positions |
| 8 | A | Particle cannon pulses doubled (per second taken as per pulse) | `m6b-a-particle-cannon` damage |
| 9 | A | Neutron blasts ignore the inner radius | `m6b-a-neutron-missile` ring damage |
| 10 | A | `death.powerCompletion` never fires | power completion vector |
| 11 | B | Detector ignores `extraRequiredKindOf` (cannot find mines) | `m6b-b-mines` dozer clears |
| 12 | B | Stealth not dropped while a forbidden condition holds | `m6b-b-stealth` moving Pathfinder |
| 13 | B | Garrison accepts over `ContainMax` | `m6b-b-garrison` fifth refused |
| 14 | B | `ImmuneToClearBuildingAttacks` ignored | `m6b-b-garrison` Fire Base keeps its Rangers |
| 15 | B | A battle-plan bonus not applied to new objects | `m6b-b-battle-plans` trained unit |
| 16 | B | `autoDeposit` pays before capture | `m6b-b-tech-buildings` |
| 17 | C | Capture changes the owner without the prep time | `m6b-c-capture` tick |
| 18 | C | Slaves not freed or killed when the master dies | `m6b-c-drones` |
| 19 | C | Subdual cap reached but no disable | `m6b-c-ecm-subdual` |
| 20 | C | Point defence targets types outside `PrimaryTargetTypes` | point-defense vector |
| 21 | D | `RadiusCursorRadius` left in the skin (AI radius 50 for every power) | `m6b-ai-power-at-most-cost` cell |
| 22 | D | Superweapon search without the EA quirks (true 2-D refinement) | same scenario, quirk vector |
| 23 | D | `teamEnterNamed` resolves templates instead of map names | `m6b-ai-garrison` |
| 24 | D | Skill set picked again each time | `m6b-ai-skillset` prefix |
| 25 | D | A v4 mapper leaves a consumed key in `unmapped` | mapper test; real `m6b.real` row |
| 26 | D | Overlay widening dropped (`^3` refused on v4) | `zh/m7-*` scenarios and the gate overlay test |
| 27 | D | The client draws enemy stealthed objects that are not detected | protocol test (hidden ids absent) |
| 28 | D | A targeting ring drawn at a constant radius | client model test against the def |

Equivalent mutants to state, not count: `PublicTimer` on a power whose only module is not a structure (no stock case); `Wealthy`/`Poor` unchanged from M6.

---

## 12. Work packages

Four coders after phase 0, on the files of 12.1. **Merge early**, each with a first slice in its first day:
- **D:** `gen.rules/4` with powers, OCL payload and garrison bones (real configs for all);
- **A:** `power.spawn` firing a fixture OCL from a command centre on the shared timer;
- **B:** the stealthed fixture infantry hidden until a detector scans;
- **C:** a fixture capture through `changeOwner`.

### 12.1 File layout and owners (P0 creates every new file as a stub)

```
content/rosters/zh-usa-china-m6b.json, scripts/make-roster.mjs          P0
packages/packs/src/{rules.ts, simComponentsV4.ts, maps.ts, simScenario.ts}  P0 types → D (rules, maps), P0 (scenario)
packages/importer/src/rules/map/components/m6b*.ts, rules/map/{specialPowers,objectCreationLists,factions}.ts,
  rules/bones.ts (FIREPOINT), rules/migrateV4.ts, maps/** (names), skin/ui additions               D
packages/importer/tests/realdata/{m6b.real.test.ts, oracle/iniOracle.ts additions}                 P0 oracle readers, D tests
packages/sim/src/
  contracts.ts, core/*, content/*, snapshot/*, scenario/*, parts/index.ts, commands/availability.ts,
  power/kernel.ts, player/economy.ts (purchase), setup/mapObjects.ts (names), ocl/runtime.ts (two seams)   P0, orchestrator afterwards
  power/modules/**, power/effects/{emp,leafletDrop,weaponBonus}.ts, payload/** (deliverPayload AI, parachute,
  smartBombHoming, bunkerBuster), superweapon/** (particleUplink, neutronMissile, neutronBlast, missileLauncher),
  airstrike/** (spectre + deployment), ocl/deliverPayload.ts, parts/m6bA.ts                           A (A2 = airstrike/**, emp, leafletDrop)
  vision/{stealth,detector,dynamicRange}.ts, contain/garrison/**, combat/hiveBody.ts, civilian/**, tech/**,
  battlePlan/**, mines/**, parts/m6bB.ts                                                             B
  specialAbility/**, ai/{commandButtonHunt,deployStyle,assaultTransport,chinookDrop,wander,hackInternet}.ts,
  drones/** (slaved), ocl/spawn.ts (spawn modes), combat/{pointDefense,projectileStream,subdual}.ts,
  combat/{damage,body,weapon}.ts (additive edits only), pilot/**, hazard/**, fire/firestorm.ts,
  contain/internetHack.ts, onCreate/preorder.ts, parts/m6bC.ts                                        C
  aiplayer/**                                                                                       D
packages/client/**, apps/game/**                                                                    D (client sub-part may go to `designer`)
tests: by directory of the owner; tests/fixtures/m6b.ts P0, m6b{A,B,C,D}.ts per package
scenarios: synthetic/m6b-{a,b,c,d}-*, zh/m6b-{a,b,c,d}-*, zh/m6b-power-* (generated by owner of the module), zh/m6b-ai-* (D)
docs/components/*.md by component owner; docs/formats/{ruleset v4, maps v2, overlay}: D; scenario v4: P0
```

No file has two owners. The core and content files change after phase 0 only through the orchestrator, with a merge note. C's edits to `combat/{damage,body,weapon}.ts` are additive, in their own commits.

### Phase 0 (orchestrator or one coder, ≈ 6)

Section 9, steps 1–9. Done condition:
```bash
npm run typecheck && npx vitest run packages/sim packages/packs packages/importer --reporter=json --outputFile=.scratch/p0.json \
 && node scripts/assert-test-count.mjs .scratch/p0.json <count at P0 start + 80> \
 && npm run scenario -- packages/sim/scenarios/synthetic \
 && GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS" \
 && npm run overlay -- validate content/overlays/m7-gate.json && npx vite build apps/game --logLevel error
```

### WP-A: powers and superweapons (≈ 40; A2 overflow ≈ 10)

- **Provides:** the power module types, airborne delivery, superweapons, A2 (Spectre, EMP, leaflets), and their specs and scenarios.
- **Consumes:** the P0 kernel; D's v4 configs (fixture literals until then); B's `dynamicShroudClearingRange` for the spy satellite (stub = a reveal circle).
- **Order:** `power.spawn` + `power.ability` + the small powers → OCL `deliverPayload` + `ai.deliverPayload` + parachute → particle cannon → neutron missile set → Frenzy, MOAB, bunker buster → A2.

Acceptance:
1. Kernel-backed power vectors pass, and mutations 6 and 10 fail them.
2. `m6b-a-a10`, `-paradrop`, `-daisy-cutter`, `-carpet-bomb`, `-napalm-strike` pass; mutation 7 fails.
3. `m6b-a-particle-cannon` and `-neutron-missile` pass; mutations 8 and 9 fail.
4. Every `m6b-power-*` of A's types passes.
5. A2 scenarios pass.

```bash
npm run typecheck && npx vitest run packages/sim/tests/{power,payload,superweapon,airstrike} --reporter=json --outputFile=.scratch/a.json \
 && node scripts/assert-test-count.mjs .scratch/a.json 180 && npm run scenario -- packages/sim/scenarios/synthetic/m6b-a-*.json
# integration: GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh/m6b-a-*.json packages/sim/scenarios/zh/m6b-power-*.json --packs "$GEN_PACKS"
```

### WP-B: vision, containers and the map world (≈ 40)

- **Provides:** stealth complete, detectors, the dynamic shroud range, garrisons and the hive body, civilian modules, tech buildings, battle plans and spy vision, mines.
- **Consumes:** P0's `changeOwner` and named objects; D's bones and configs.
- **Order:** stealth + detector → garrison → civilian modules → tech buildings → battle plans → mines.

Acceptance:
1. Stealth and detector vectors pass; `m6b-b-stealth` passes; mutations 11 and 12 fail.
2. `m6b-b-garrison` and `-civilian-collapse` pass; mutations 13 and 14 fail.
3. `m6b-b-tech-buildings` passes; mutation 16 fails.
4. `m6b-b-battle-plans` passes; mutation 15 fails.
5. `m6b-b-mines` passes.
6. Spawning all 64 maps' placements emits no `unportedComponent` for the ten map-only types.

```bash
npm run typecheck && npx vitest run packages/sim/tests/{vision,contain,civilian,tech,battlePlan,mines} --reporter=json --outputFile=.scratch/b.json \
 && node scripts/assert-test-count.mjs .scratch/b.json 220 && npm run scenario -- packages/sim/scenarios/synthetic/m6b-b-*.json
# integration: GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh/m6b-b-*.json --packs "$GEN_PACKS"
```
(220 includes the M6 vision and contain tests, which must still pass.)

### WP-C: the remaining unit behaviours (≈ 39)

- **Provides:** `specialAbility` with sticky bombs, `commandButtonHunt`, drones and spawn modes (with the M8 count hook), point defence, deploy style, the assault transport, the Combat Chinook, pilots, poison and cleanup, flame streams and the firestorm, hackers, preorder, subdual and the damage types, the weapon keys.
- **Consumes:** P0's `changeOwner` and the `enslave` seam; A's `power.ability` slot (stub until A); B's stealth for the Black Lotus (stub = innate only).
- **Order:** `specialAbility` capture → the other ability modes → drones → point defence and deploy → the rest.

Acceptance:
1. `m6b-c-capture` and the ability scenarios pass; mutation 17 fails.
2. `m6b-c-drones` passes; mutation 18 fails; `spawnCountUpgrade` has its vector.
3. `m6b-c-ecm-subdual` and `-point-defense` pass; mutations 19 and 20 fail.
4. Every other `m6b-c-*` passes.

```bash
npm run typecheck && npx vitest run packages/sim/tests/{specialAbility,drones,combat,pilot,hazard,ai,fire,contain} --reporter=json --outputFile=.scratch/c.json \
 && node scripts/assert-test-count.mjs .scratch/c.json 420 && npm run scenario -- packages/sim/scenarios/synthetic/m6b-c-*.json
```
(420 includes the existing combat, ai, fire and contain tests.)

### WP-D: importer v4, then the client, then AI completion (≈ 33)

- **Provides:**
  - 6.1–6.6 (the importer merge on day 1–2);
  - the client of section 7;
  - section 8's AI;
  - the 16 pairing scenarios and the walkthrough log;
  - `ruleset.md` v4 and `maps.md` v2.
- **Consumes:** P0 types; A, B and C commands (all through availability, so stubs suffice until they land).

Acceptance:
1. A literal mapper test for every v4 type; mutation 25 fails; the real import is clean; `migrate-rules --to 4 --data` equals a fresh import.
2. Client model tests: the promotion panel, power buttons, the targeting ring (mutation 28), the timer list, stealth (mutation 27), garrison pips, eight-side setup; counts asserted.
3. The AI vectors and `m6b-ai-*` pass; mutations 21–24 fail.
4. All 16 pairings reach the AI bounds of section 10, with the tick budget recorded.

```bash
npm run typecheck && npx vitest run packages/importer/tests/rules packages/importer/tests/maps packages/packs/tests packages/client apps/game/tests packages/sim/tests/aiplayer --reporter=json --outputFile=.scratch/d.json \
 && node scripts/assert-test-count.mjs .scratch/d.json 520 \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/{rules,ai,m6,m6b}.real.test.ts \
 && npx vite build apps/game --logLevel error && curl -sfk -o /dev/null https://<host>:7111/
```

### Phase 2: integration (orchestrator plus one coder, ≈ 4)

1. Merge in the order D importer → A, B and C first slices → the rest → D's AI last.
2. Run every zh scenario on a fresh v4 import; record the pairing bounds once with a reason; check the Chrome hashes.
3. Do the walkthrough; regenerate the inventory (statuses), then update `MODULE_MAP` statuses: they are stale today (e.g. `flammable`, `parkingPlace` say unported but are registered).
4. Fidelity layer 3: one side-by-side general game in the WebAssembly port (first science bought, first power used, the timer).
5. Reconcile the docs after merging and deploying.

### Order, overlap and sizes

```
P0 ─┬─> D importer v4 ─merge─> D client ──────────────> D AI completion ─┐
    ├─> A power.spawn ─merge─> payload ─> superweapons ─> A2 (overflow) ──┤
    ├─> B stealth ─merge─> garrison ─> civilian/tech ─> plans ─> mines ───┼─> phase 2
    └─> C capture ─merge─> abilities ─> drones ─> the rest ───────────────┘
```

- **Sizes:** P0 6; A 40.5 (framework 3, small powers 5, payload 8, particle cannon 5, neutron set 6, effects 3, A2 10, specs and scenarios 3); B 40 (stealth 6.5, garrison 7, civilian 7.5, tech 5, plans 6, mines 5, specs and scenarios 3); C 39.5 (abilities 6, hunt 2, drones 5, point defence and deploy 4, transports 4, pilots 2, hazard 2, flame 2.5, hackers 2.5, subdual and damage 2.5, weapon keys 2, preorder 0.5, specs and scenarios 3, overflow buffer 1.5); D 33 (importer 12, client 12, AI 9); integration 4 → ≈ 162.
- **Long poles:** A and B. At A's second merge the orchestrator hands A2 to whoever has finished, likely D or C.
- **Rollback:** each package reverts as one merge; `gen.rules/4` and `gen.map/2` are new outputs with converters.

---

## 13. Cross-cutting concerns

- **Determinism:**
  - power slots, the shared table, battle-plan counts, garrison slots, slave links and the mine state are hashed in id and player order;
  - the client-only stealth opacity is not hashed;
  - AI draws (superweapon grid direction, skill set) come from `ctx.rng`, and EA's own draws from the logic stream are noted as the M6 deviation;
  - payload and paradrop positions draw from the logic stream in EA order (`GameLogicRandomValue` sites ported one for one).
- **Purity:** `@threat-command/sim/src` stays pure; the purity proxy covers the new AI kinds.
- **Performance:** mean and p95 ticks are recorded for the 16 pairings. Detectors scan on their period (500 ms), not every tick; garrison target tracking runs on the EA update rate; mines use partition queries.
- **Observability:**
  - every power, science, owner change, garrison, detection and mine is an event;
  - `aiDebug` shows the skill set, power readiness and the last superweapon target;
  - the import ledger lists any script kind still unsupported;
  - the runtime census reports `unportedComponent` once per type.
- **Security, infrastructure, secrets, auth, LLM:** unchanged (M4 D12). Dev only on crichton, ports 7100/7101 and 7110/7111 live, QA on 7120–7139, no new ports, no secrets, no Supabase, no OpenRouter, no prod. `./deploy-dev.sh --restart-only` after the client merge, then curl both front doors. No EA data committed: the roster file is ids only, and scenarios carry hand-typed derived numbers.

---

## 14. Risks and trade-offs

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| Scope is ≈ 40 % over the roadmap figure | High / medium | Sized explicitly; A2 overflow; the generals add data, not mechanics; cut order if needed is A2, then the civilian topple and collapse, then the Spectre (each reported, never silently) |
| `specialAbility` (2,078 LOC) and `GarrisonContain` (2,061) hide sub-mechanics | Medium / high | Port per mode with a scenario per mode; first slices are capture and stealth; the fixture has a three-fire-point building |
| `DeliverPayloadAIUpdate` depends on the in-flight jet locomotors | Medium / medium | Phase 0 step 0 gate; payload aircraft use `wings` as the M6 jets do |
| Owner change has many dependents (production, power, vision, AI teams, garrisons) | Medium / high | One kernel function in P0 with a vector per dependent; capture and tech buildings both call it |
| The full roster breaks the tick budget | Medium / medium | Measured per pairing; detector and garrison rates as EA; profile in phase 2 |
| The overlay schema bump strands solar.io's presets | Low / medium | `^3` widened by `migrateOverlay`; the writers move to `>=3`; mutation 26 |
| AI pairings stall (as M6's Hard vs Hard did) | Medium / low | Behavioural bounds recorded with a reason; a stall is reported, not widened |

**Alternatives considered:**
- *Bump `gen.scenario` and keep `gen.rules/3` additive* vs *bump to `gen.rules/4`* (chosen, as the brief asks): additive v3 would avoid the overlay widening, but power data needs new kind fields and a converter either way.
- *Implement special powers per module with private timers* vs *one kernel in P0* (chosen): three packages and the AI need readiness; shared-synced timers live on the player, so a per-module design would be wrong for 30 of the 43 templates.
- *Build GLA's mechanics now* vs *general mechanisms only* (chosen): stealth, garrisons, abilities, mines and payload aircraft are written without USA or China names, so GLA adds data and its own modules later.
- *Skip civilians and tech buildings as "map scenery"* vs *port them* (chosen): 61 of 64 maps carry garrisonable buildings and 55 carry oil derricks, and the AI's garrison and capture scripts need them.

---

## 15. Decisions

### For the orchestrator (recommendations)

| # | Question | Recommendation |
|---|---|---|
| M6b-D1 | The power and science kernel and `changeOwner` are real code in phase 0, not stubs | **Accept** (every package needs them) |
| M6b-D2 | `gen.rules/4`, `gen.map/2` (names), `gen.scenario/4`, snapshot v4 | **Accept** |
| M6b-D3 | `RadiusCursorRadius`, `ViewObject*` and `ShortcutPower` move from the skin into the ruleset | **Accept** (EA's AI reads the radius) |
| M6b-D4 | Overlays: `^3` read as `^3 || ^4` through `migrateOverlay`; writers default to `>=3`; the Forge bridge minor bump stays on the local branch | **Accept** |
| M6b-D5 | The roster filter remains, widened to the eight sides by a generated ids-only file | **Accept** |
| M6b-D6 | One planned hash re-record in phase 0 | **Accept** |
| M6b-D7 | 16 AI pairings with behavioural bounds; every other expectation from the oracle | **Accept** |
| M6b-D8 | The client sub-part of WP-D may be given to the `designer` seat on the same files | **Accept** if a seat is free |

### For solar.io (defaults taken so the build continues; each reversible)

| # | Question | Default |
|---|---|---|
| M6b-S1 | EA's AI superweapon targeting has two quirks: the grid shrinks only in x, and the fine search runs along a diagonal. Port them as written (EA's feel), or fix them (better aim)? | **Port as written**, like M5-S1 |
| M6b-S2 | Trains (5 objects on stock maps) stay out with bridges and roads (M3b, next on the roadmap) | **Out of M6b** |
| M6b-S3 | Enemy superweapon countdowns are shown to everyone, as EA does for public timers | **As EA** |

---

## 16. Not in M6b

GLA and its generals; bridges, roads and trains (M3b); GLA-only modules (tunnels, hijack, car bombs, sabotage, booby traps, disguise, demo traps, the battle bus, POW trucks); the look pass (particles and FX, real beams and decals); the original `.wnd` panels; music; campaign and multiplayer.

---

## 17. Architecture verdict

**Safe to start with caveats.**

- **Verified:** the data paths (roster closure, power templates, OCL payload rows, garrison names, tech placements, the registry gap), the EA rules the kernel copies (shared timers, science wake, pause, purchase) and the AI's targeting and skill sets, against the source and the fresh import.
- **The four packages** own disjoint files with merge-early slices.
- **Caveats:**
  - phase 0 step 0 must confirm the locomotor work landed;
  - the size (≈ 162) exceeds the roadmap's 112–122 and should be seen by solar.io (it does not block);
  - the owner change and the payload aircraft are the riskiest seams, and each has a first-day vector;
  - two details are unverified and named where used: the refund rule of `Object::setTeam`, and `Lazr_LaserCannon` being dead data;
  - the AI pairing outcome bounds are behavioural and recorded once with a reason.
