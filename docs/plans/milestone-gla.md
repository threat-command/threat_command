# Milestone 9 (GLA) — The GLA faction and its three generals: implementation plan

Oct 20, 2026 · systems-architect-planner · for repo `main` at `895e755`, with M3b (bridges and roads) and projectile collision assumed merged before phase 0

**How claims are marked.** **[verified]** = checked this session in EA's GPL source under `.ref/CnC_Generals_Zero_Hour/GeneralsMD/Code/GameEngine` (file and line), in a fresh real import, in the repo's code, or by running code. **[unverified]** = an estimate or an assumption; the named owner confirms it before relying on it. Sizes are M2 agent-days (S 0.5, M 1, L 2, XL 5). They are relative weights: M6's ≈ 103 took about 4 h of wall clock.

**Evidence base.**
- The fresh import: `npm run threat-command -- import --data "$GEN_ZH_DATA" --out /private/tmp/gen-packs-gla-plan --profile stock --maps official`. It took 40.6 s and wrote `gen.rules/4`, 12 `skirmishAi` plans, 0 unknown keys. The worst files are the same animation and model files as before.
- Two scratch scripts, kept in the scratchpad and not in the repo:
  - `gla-inv.mts` walks the four GLA sides with the `make-roster.mjs` rules, follows every id token to a closure, and lists each closure module type against the factories `realParts` registers. It runs `realParts(flat(8,8), content)` on the real content (137 registered types).
  - `ai-kinds.mts` checks every compiled script kind of the 12 AI plans against the sim's `ACTIONS` and `CONDITIONS` maps.

**Work in flight, not planned over.**
- M3b: map import, `path/*` layers, terrain rendering, trains.
- Projectile collision: `combat/projectiles/*`, `ai.missile`, `projectileStream`.

Nothing below edits those files. The Scud Storm missile (`ai.missile`) and the Toxin Truck's spray are consumed as they are. Phase 0 step 0 checks that both pieces of work have landed.

---

## 1. Summary

This milestone makes **the four GLA sides** playable in skirmish against EA's script-driven AI:
- GLA;
- the Demolition General (`Demo_`);
- the Stealth General (`Slth_`);
- the Toxin General (`Chem_`).

With them, all 12 Zero Hour sides are playable. The Boss general stays out: EA hides it from the skirmish list as a locked challenge general (`GameNetwork/GUIUtil.cpp:262–269`) [verified].

**Four findings shape the plan.**

1. **M6b already built most of what GLA needs.** The four sides' closure is 236 objects, 26 upgrades, 21 sciences and 15 power templates. It uses 96 module types, and 71 of them already have a factory [verified, `gla-inv.mts`]. Those 71 include:
   - stealth, `upgrade.stealth` (Camo Netting and Camouflage) and detectors;
   - `specialAbility` (capture, timed charges, and booby-trap plumbing);
   - `container.garrison` (the Palace) and `body.hive` (the Stinger Site);
   - continuous `spawn` and `slaved`;
   - `power.spawn` with `deliverPayload` (Anthrax);
   - `autoDeposit` (the Black Market) and `poisoned`;
   - crate drops (`SalvageCrateData`, gated on the `salvager` killer kind and `SCIENCE_GLA`).

   **25 types have no factory** and are listed in section 4. Their EA source totals ≈ 26 agent-days by the M2 rule. Six registered types are partial for GLA: stealth disguise, the booby-trap triggers, `commandButtonHunt` enter buttons, eight `TransportContain` keys, `KILL_PILOT` damage, and the OCL `attack` shot count.
2. **The three generals are data, not mechanics.** The only differences are:
   - Demo has no Hijacker or Saboteur. It adds `Demo_Upgrade_SuicideBomb` (an upgrade-gated `death.fireWeapon` plus `upgrade.commandSet`), and gives Kell timed and remote charges (existing `specialAbility` modes).
   - Stealth has no Scorpion, Marauder or Scud Launcher. It adds the Terrorist bike and innate stealth on Rebels, and its command centre gets `upgrade.stealth`.
   - Toxin has no Hijacker or Saboteur, and swaps Anthrax Beta for Gamma.

   Every module type a general adds is already registered [verified, component diff per `Demo_`/`Slth_`/`Chem_` object].
3. **The compiled AI covers GLA except nine kinds.** The importer already compiles the four GLA plans (317–322 scripts, 110–126 teams). Each leaves the same 9 kinds `unsupported` because they have no vocabulary row [verified, `skirmishAi.json` `unsupported`, `vocabulary.ts`]:
   - actions: `AI_PLAYER_BUILD_TYPE_NEAREST_TEAM`, `SET_RANDOM_TIMER`, `SET_RANDOM_MSEC_TIMER`, `TEAM_GUARD_IN_TUNNEL_NETWORK`, `TEAM_INCREASE_PRIORITY`;
   - conditions: `PLAYER_TRIGGERED_SPECIAL_POWER`, `PLAYER_COMPLETED_SPECIAL_POWER`, `TEAM_ENTERED_AREA_ENTIRELY`, `TEAM_SOME_HAVE_OBJECT_STATUS`.

   Every other compiled GLA kind is registered in the sim [verified, `ai-kinds.mts`]. The USA and China plans have 0 unsupported kinds. GLA scripts also drive GLA command buttons through existing team orders, and those reach GLA modules that do not exist yet. The buttons are disguise, GPS Scrambler, sabotage, Kell's snipe, Rebel capture, Camo Netting and the Bomb Truck upgrade.
4. **Two of the brief's named modules are not used by stock data.** No stock object declares `ProneUpdate` or `MobNexusContain` [verified, `objects.json`]. The Angry Mob nexus is `spawn` + `productionExit.queue`, with `MobMemberSlavedUpdate` on its members. The Battle Bus is `UndeadBody` + `BattleBusSlowDeathBehavior`. "Prone infantry" is not built: it has no stock user, so no gate could test it.

**Work split.** Phase 0 adds:
- the tunnel tracker on the player;
- build variations in `World.create`;
- the enter-and-collide seam (hijack, car bomb, sabotage);
- `specialPowerConstruct`;
- the new commands, events and statuses;
- `gen.rules/5`, `gen.scenario/5`, snapshot v5 and the 12-side roster;
- `fixture:gla`, the manifest and the stubs.

Then four coders work on disjoint files:
- **A, workers, holes and the GLA base:** `ai.worker`, rebuild holes, fake buildings, salvage, Cash Bounty, Stinger spawn points, the Demo Trap, and the GLA powers (Scud Storm, Sneak Attack, GPS Scrambler and the ported-power twins).
- **B, containers, riders and transports:** tunnels, `RiderChangeContain`, the Battle Bus, transport keys, the mob, Toxin puddles, Kell's kill-pilot and the infantry re-crew.
- **C, deception and infiltration, then AI completion:** disguise, booby traps, hijack, car bomb, the seven sabotage collides, enter-type hunts, then the AI kinds, the worker branches of the AI economy and the 12 pairings.
- **D, importer `gen.rules/5` first** (it feeds everyone), then the client.

**Size ≈ 96 agent-days:** P0 7, A 22.5, B 17, C 24, D 21, integration 4. That is below the roadmap's 110–130 (`milestone-7.md` §16), because M6b ported the general mechanisms GLA reuses. At M6's measured pace (≈ 20 estimated days per wall-clock hour with four coders), this is ≈ 5–6 h of agent wall clock plus solar.io's checks.

---

## 2. Gate and why

**Gate.** On solar.io's install, each of the four GLA sides plays a skirmish on a stock map against a Medium AI of any of the 12 sides. It uses the full GLA roster, and the setup lists all 12 sides. Every buildable object, upgrade, science and power of those sides works as EA's data says, and the AI uses them. Proven by:
1. conformance scenarios whose expected values come from the INI through the independent oracle (headless and in Chrome, same hashes);
2. 12 AI-vs-AI pairings with behavioural bounds;
3. an Agent Brave walkthrough.

**Why this gate.** solar.io asked for the whole game. GLA's mechanics are the ones most likely to ship dead: a hole that never rebuilds, a tunnel that drops its occupants, a disguise the enemy sees through. Each of those is the "unreachable feature" shape. So every mechanism has a scenario pinned to data numbers, and the pairings run GLA against every other faction.

---

## 3. Verified facts the design rests on

### 3.1 Roster [verified, `gla-inv.mts` on the fresh import]

| Side (faction id) | Buildable | Upgrades | Powers (button) | Sciences |
|---|--:|--:|--:|--:|
| GLA (`zh.FactionGLA`) | 34 | 24 | 9 | 17 |
| Demolition (`…GLADemolitionGeneral`) | 32 | 19 | 11 | 15 |
| Stealth (`…GLAStealthGeneral`) | 32 | 20 | 8 | 14 |
| Toxin (`…GLAToxinGeneral`) | 32 | 19 | 7 | 15 |
| **Union** | **130** | **26** | **13 (+2, see below)** | **21** |

Closure: 236 objects (770 entries of all kinds).

**Base GLA buildable:**
- structures: Command Center, Supply Stash, Barracks, Arms Dealer, Black Market, Palace, Scud Storm, Tunnel Network, Stinger Site, Demo Trap, and five fakes (CC, Barracks, Supply Stash, Arms Dealer, Black Market);
- infantry: Worker, Rebel, RPG Trooper (`TunnelDefender`), Terrorist, Angry Mob, Hijacker, Jarmen Kell, Saboteur;
- vehicles: Technical, Scorpion, Marauder, Quad Cannon, Toxin Truck, Rocket Buggy, Radar Van, Bomb Truck, Scud Launcher, Combat Bike, Battle Bus.

**Powers:**
- Scud Storm, Anthrax Bomb, GPS Scrambler, Rebel Ambush (levels 1–3), Emergency Repair (+`Early_`);
- Radar Van Scan;
- the Rebel's capture and booby trap;
- the Bomb Truck's disguise;
- Demo Kell's timed and remote charges.

**Two powers the roster script misses**, which phase 0 fixes:
- **Sneak Attack** is reached through `Command_SneakAttack`, a `specialPowerConstruct` action that `make-roster.mjs` does not follow.
- **Cash Bounty 1–3** is passive: `CashBountyPower` modules on the command centre, with no button.

**The Technical has `BuildVariations`** (three chassis) [verified]. EA picks one at creation with `GameLogicRandomValue` (`ThingFactory.cpp:310–317`), and `isEquivalentTo` counts them as one type (`ThingTemplate.cpp:1500–1520`) [verified]. The sim has no build variations today [verified, no `buildVariations` reader in `packages/sim/src`].

### 3.2 GLA mechanisms in EA [verified unless marked]

| Mechanism | Rule | Source |
|---|---|---|
| **Worker** | One object is both dozer and supply gatherer (`WorkerAIUpdate`, 1,485 LOC). The AI does not take a worker that is ferrying supplies or forced into "wanting" (`AIPlayer.cpp:3226–3240`). A new stash spawns one free worker (`spawn` one-shot) and forces it into wanting (`SupplyCenterProductionExitUpdate.cpp:135`). Data: `MaxBoxes 1`, `SupplyWarehouseActionDelay 150`, `BoredTime 5000`, `BoredRange 150`, and `Upgrade_GLAWorkerShoes` → `WorkerShoesLocomotor` | `WorkerAIUpdate.cpp`; worker block |
| **Holes** | On death, a structure that is player-owned, active and not under construction spawns `HoleName`. The hole takes the structure's position, orientation, geometry and script name, gets `HoleMaxHealth` (500 for the Barracks), and receives the dead building's attackers (`RebuildHoleExposeDie.cpp` `onDie`). After `WorkerRespawnDelay` (20,000 ms) the hole spawns a worker. The worker `construct`s the template (or resumes it), and attackers move to the new site. The worker is made unselectable, the hole is `masked`, and booby traps transfer. A dead worker or site restarts the wait. The hole heals `HoleHealthRegen%PerSecond` (0.5 %) × max per second. When the site completes, the name passes to it and the hole and worker are destroyed (`RebuildHoleBehavior.cpp` `update`) | 57 holes / 57 `RebuildHoleExposeDie` users in data |
| **Tunnels** | A per-player tracker holds one shared contain list. Capacity is `MaxTunnelCapacity` (GameData; **10, in `gameData.unmapped` today**). Destroying a tunnel moves its occupants' "entered by" to another tunnel. Destroying the last tunnel kills everyone inside (cave-in). Occupants heal to full after `TimeForFullHeal` (5,000 ms), or by max/frames per frame before that (`TunnelTracker.cpp:204–297`) | `TunnelContain.cpp` (552), `TunnelTracker.cpp` (412) |
| **Salvage** | Only a `salvager` can pick up a salvage crate. The order is: armour if `armorSalvager` and not at `CRATE_UPGRADE_TWO`; else a weapon upgrade if `weaponSalvager` and not at `CRATEUPGRADE_TWO` and `WeaponChance` (100 %) passes; else a level if trainable and not heroic and `LevelChance` (25 %) passes; else money between `MinMoney` and `MaxMoney` (25–75). It sets the `ARMORSET_CRATEUPGRADE_*` model conditions | `SalvageCrateCollide.cpp:120–230`; `SalvageCrate` block |
| **Disguise** | The Bomb Truck's `disguiseAsVehicle` ability calls `StealthUpdate::disguiseAsObject(target)`. It takes the target's template and player, or the target's own disguise. The transition lasts `DisguiseTransitionTime` (2,000 ms), or the reveal time (1,000 ms) going back. Everyone sees the disguise model. Allies see true colours, enemies see the disguised player's colour (`StealthUpdate.cpp:939–1060`). It sets the `DISGUISED` status and model condition | Bomb Truck `stealth` block (`disguisesAsTeam Yes`, `revealDistanceFromTarget 100`) |
| **Booby trap** | The Rebel's ability attaches a `BoobyTrap` sticky bomb to a neutral or allied building. `checkAndDetonateBoobyTrap` (scan range 25 + radius) fires it on: a rider entering (`OpenContain.cpp:289`), capture and other ability hits (`SpecialAbilityUpdate.cpp:1022, 1337, 1437, 1534`), car-bomb conversion (`ConvertToCarBombCrateCollide.cpp:121`), and the target's death (`Object.cpp:4575`) | `Object.cpp:932–975` |
| **Hijack / car bomb / sabotage** | The infiltrator walks into the target, and a crate collide runs on contact. Hijack: an enemy `VEHICLE` changes owner and the hijacker rides inside (`HijackerUpdate` re-exits it when the vehicle dies; `ParachuteName` for air). Car bomb: a neutral or allied `VEHICLE` gains the car-bomb weapon set. Sabotage, by building type: power plant off for `SabotagePowerDuration` (30,000 ms, making `getEnergySupplyRatio` 0, `Energy.cpp:87–91`); supply centre loses `StealCashAmount` (1,000) to the saboteur's owner; military factory paused for `SabotageDuration` (30,000); internet centre for 15,000; command centre and superweapon have their powers reset; a fake building is revealed and destroyed | 7 `Sabotage*CrateCollide.cpp` (188–231 LOC each) |
| **Mob** | The nexus is an immortal, selectable `spawn` (`spawnNumber 10`, `initialBurst 5`, `spawnReplaceDelay 30,000`). Members run `MobMemberSlavedUpdate`: they catch up past `MustCatchUpRadius 40`, are content inside `NoNeedToCatchUpRadius 15`, move with `Squirrelliness 0.05`, and give up after `CatchUpCrisisBailTime 30`. `Upgrade_GLAArmTheMob` switches their weapon set (registered) | `MobMemberSlavedUpdate.cpp` (471) |
| **Combat Bike** | `RiderChangeContain` holds one rider (`Slots 1`, `InitialPayload GLAInfantryRebel`). Each of `Rider1..7` maps a template to: a model condition `RIDERn`, a weapon-set flag `WEAPON_RIDERn`, a status `STATUS_RIDERn`, a command set, and a locomotor set (`SET_SLUGGISH` for the Terrorist). An empty bike scuttles after `ScuttleDelay` (1,500 ms) with `ScuttleStatus TOPPLED`. `KILL_PILOT` on a moving bike kills the bike; on a stopped bike it evacuates and kills the rider (`ActiveBody.cpp:389–440`) | bike block; `RiderChangeContain.cpp` (495) |
| **Battle Bus** | `UndeadBody` gives a second life of `SecondLifeMaxHealth` (650) with `SECOND_LIFE` armour (the structure armour set). `BattleBusSlowDeathBehavior` throws the bus (`ThrowForce 100`), applies `PercentDamageToPassengers 50 %`, runs `OCLStartUndeath` / `OCLHitGround`, and destroys the empty hulk after 1,000 ms | `UndeadBody.cpp` (187), `BattleBusSlowDeathBehavior.cpp` (326) |
| **Jarmen Kell** | His snipe is `Command_GLAInfantryJarmenKellSnipeVehicleAttack`, a `fireWeapon` of his secondary weapon (`KILL_PILOT`). A sniped vehicle becomes `DISABLED_UNMANNED` and neutral, and is deselected and idled (`ActiveBody.cpp:423–433`). **Any infantry that collides with an unmanned vehicle re-crews it:** it defects to the infantry's team, takes its name, and the infantry is destroyed (`PhysicsUpdate.cpp:1206–1227`). The sim treats `killPilot` as no-op damage (`combat/body.ts:247`) and has no re-crew | — |
| **Scud Storm** | `power.spawn` runs OCL `SUPERWEAPON_ScudStorm`, one step `attack { numberOfShots 9 }` (EA `AttackNugget`). Reload 300,000 ms with a public timer. The sim's `runAttack` calls `attackPosition` and **ignores `numberOfShots`** (`ocl/runtime.ts:276–283`) | power and OCL rows |
| **Sneak Attack** | `specialPowerConstruct` places `GLASneakAttackTunnelNetworkStart`, which lives 5,000 ms, fires three shockwaves, then `death.spawn`s `GLASneakAttackTunnelNetwork`, a `container.tunnel` on the player's network (all registered except the tunnel). The sim has no `specialPowerConstruct` handler [verified, `commands/availability.ts` `case` list] | CC command set |
| **GPS Scrambler** | OCL → `GPSScrambler_InvisibleMarker` with `GrantStealthBehavior`: radius grows from `StartRadius 20` to `FinalRadius 100` at `RadiusGrowRate 10`, granting stealth to `VEHICLE INFANTRY` | — |
| **Fake buildings** | 125-credit fakes with `upgrade.replaceObject` (`Upgrade_BecomeReal*` → the real template) and a `Detonate` button (`fireWeapon` of `SuicideWeapon`, registered) | — |
| **Demo Trap** | `DemoTrapUpdate`: proximity mode by default (secondary slot), manual (tertiary), detonation (primary). Fires within `TriggerDetonationRange 40` when not ignoring the target type; `DetonateWhenKilled` | — |
| **Stinger Site** | `body.hive` (registered) plus `productionExit.spawnPoint` (`SpawnPoint` bones) for 3 Stinger soldiers, replaced every 30,000 ms | — |
| **Toxin Truck** | `FireOCLAfterWeaponCooldownUpdate`: after `MinShotsToCreateOCL 4` secondary shots, it runs `OCL_PoisonFieldMedium` with a lifetime of 10,000 ms per second of firing, capped at 180,000 ms | — |
| **Cash Bounty** | `CashBountyPower` × 3 on the CC (`Bounty 5 % / 10 % / 20 %`, gated by `SCIENCE_CashBounty1..3`): a share of each kill's cost | — |

**Build speed: EA's literal rule halves every GLA build [verified in code; unverified in the shipped game].** GLA objects have `EnergyProduction 0` and no consumers, so `getEnergySupplyRatio()` returns 0 (`Energy.cpp:93–96`). The penalty in `calcTimeToBuild` (`ThingTemplate.cpp:1564–1579`) with stock `LowEnergyPenaltyModifier 1` and `Min/MaxLowEnergyProductionSpeed 0.5/0.8` then gives a rate of 0.5 for every GLA build, units included.

M5-S1 ported this rule as written for USA and China before their first plant. For GLA it applies all game: a Scud Storm would take 120 s, not 60 s. The INI build times are not halved to compensate (Rebel 5 s, Ranger 5 s, Barracks 10 s for all three factions). This is decision **G-S1** (section 15). Phase 0 times one GLA build in the reference port before anyone relies on it.

### 3.3 The importer [verified]

- 24 of the 25 types in section 4 are imported with an empty config and their INI lines in `unmapped`. `body.undead` keeps its body config, and only `SecondLifeMaxHealth` is unmapped. The keys per type are listed in the scratchpad output; examples are `RebuildHole*`, `Rider1..7`, `TimeForFullHeal`, `Sabotage*Duration` and `StealCashAmount`.
- Partial keys on registered types:
  - `TransportContain`: `GoAggressiveOnExit` ×10, `DelayExitInAir` ×5, `WeaponBonusPassedToPassengers` ×4, `ScatterNearbyOnExit`, `OrientLikeContainerOnExit`, `KeepContainerVelocityOnExit`, `ExitPitchRate`, `DestroyRidersWhoAreNotFreeToExit` (×3 each);
  - `UndeadBody`: `SecondLifeMaxHealth`;
  - GameData: `MaxTunnelCapacity`.
  - Skin keys: `InitiateSound`, `DoCaptureFX`, `EnterSound` and the like go to the skin.
- **A latent M6b seam bug:** `AllowAttackGarrisonedBldgs` is filed in the `rules` domain (`domains.ts:65`) but never mapped. 17 weapons keep it in `unmapped`, including the Toxin Truck, the GLA tunnel guns, the Ranger flash-bang and the Dragon Tank flame. Yet `contain/garrison/estimate.ts:18` reads `weapon.native.allowAttackGarrisonedBldgs`, which is therefore always undefined. Fixing it moves the USA and China pairings that involve garrisons, so it is a planned re-record (section 13).

### 3.4 The AI [verified]

**GLA scripts drive GLA buttons through these registered orders:**
- `skirmishFireSpecialPowerAtMostCost` on Scud Storm, Anthrax and Ambush;
- `teamAllUseCommandButtonOnNearestObjectType` with `Command_DisguiseAsVehicle` ×4 and `Command_GPSScrambler` ×2;
- `teamHuntWithCommandButton` with:
  - Kell's snipe ×2;
  - Rebel capture ×1;
  - `Command_SabotageBuilding` ×2;
  - `Command_AmericaMissileDefenderLaserGuidedMissiles`, a USA button in a GLA script: dead data, inert because no GLA team member has it;
- `teamCaptureNearestUnownedFactionUnit` ×5, which captures unmanned vehicles and so needs the re-crew;
- `teamPartialUseCommandButton` (Bomb Truck HE upgrade);
- `teamUseCommandButtonAbility` (Camo Netting);
- `buildSupplyCenter` ×14 (the stash, built by a worker);
- `teamEnterNamed` ×24.

**What else the AI needs:**
- **Workers in the economy:** the AI's dozer and harvester filters already accept the `dozer` and `harvester` kinds (`aiplayer/objects.ts:18–20`). EA's worker branches ("since workers can be dozers", `AIPlayer.cpp:3226–3240`, and `selectTeamUnit` `:1124`) are not ported.
- **Skill sets:** two per GLA side, for example `ScudLauncher, CashBounty1–3, SneakAttack, GPSScrambler, AnthraxBomb`. They use the M6b path unchanged.

---

## 4. Inventory: module types to build, with owners

Status: **none** = no factory in `realParts` (verified by running the registry against the closure); **partial** = registered, missing the named part. Users = objects in the four sides' closure. Size by the M2 LOC rule.

| Engine type (EA module) | Status | Users | EA LOC | Size | Owner |
|---|---|--:|--:|---|---|
| `ai.worker` (WorkerAIUpdate): dozer + gatherer brains over `ai/dozer` and `supply/truck` | none | 4 | 1,485 | XL → 4 (reuse) | A |
| `death.rebuildHole` (RebuildHoleExposeDie) | none | 36 | 231 | M 1 | A |
| `rebuildHole` (RebuildHoleBehavior) + masked hole, reconstruct status, attacker and name transfer | none | 9 | 491 | L 2 + 1 | A |
| `upgrade.replaceObject` (fake → real) | none | 20 | 149 | S 0.5 (+1 fake-building twins) | A |
| `crate.salvage` (SalvageCrateCollide) | none | 1 | 300 | M 1 | A |
| `power.cashBounty` (CashBountyPower) | none | 4 | 220 | M 1 | A |
| `productionExit.spawnPoint` | none | 4 | 239 | M 1 | A |
| `demoTrap` (DemoTrapUpdate) | none | 4 | 321 | M 1 | A |
| `grantStealth` (GPS Scrambler) | none | 1 | 255 | M 1 | A |
| OCL `attack` `numberOfShots` (Scud Storm) | partial | 4 | — | M 1 | A |
| `specialPowerConstruct` handler (Sneak Attack placement and validity) | none | 4 | — | 1.5 | P0 dispatch → A |
| `container.tunnel` (TunnelContain) on the P0 tracker | none | 5 | 552 + 412 | L 2 + 1 | P0 tracker → B |
| `container.riderChange` (RiderChangeContain) | none | 5 | 495 | L 2 + 0.5 | B |
| `body.undead` (UndeadBody) | none | 4 | 187 | M 1 | B |
| `slowDeath.battleBus` | none | 4 | 326 | M 1 | B |
| `container.transport` keys (8) | partial | 13 | — | 1.5 | B |
| `mobMemberSlaved` (MobMemberSlavedUpdate) + nexus interplay | none | 6 | 471 | L 2 + 0.5 | B |
| `spawnAfterCooldown` (FireOCLAfterWeaponCooldownUpdate) | none | 4 | 266 | M 1 | B |
| `killPilot` damage + infantry re-crew on collision | partial | Kell ×4 (+ Neutron shells) | — | 1.5 | B |
| `stealth` disguise (perception, transitions, reveal) | partial | 4 | part of 1,229 | 3 | C |
| `specialAbility` `disguiseAsVehicle` and booby-trap trigger hooks | partial | 8 | part of 2,078 | 2 | C |
| `hijacker` + `infiltrate.hijack` | none | 3 + 3 | 261 + 299 | M + M | C |
| `infiltrate.carBomb` | none | 4 | 200 | M 1 | C |
| `infiltrate.{powerPlant, supplyCenter, militaryFactory, commandCenter, superweapon, internetCenter, fakeBuilding}` | none | 3 each | 188–231 each | 3 (shared base) | C |
| `commandButtonHunt` with enter-type buttons | partial | 22 | — | 1 | C |
| AI: 9 kinds (sim side), worker branches, GLA buttons, holes in the base plan | — | 4 plans | — | 9 | C |
| Importer: 24 mappers, 4 key fixes, 9 AI vocabulary rows, `migrateV5` | — | — | — | 11 | D |

Not built: `prone` and `container.mobNexus`, because no stock object uses them [verified]; the campaign `GC_*` objects.

---

## 5. Design by system

### 5.1 Build variations (P0, real)

`World.create(template, …)` resolves a template with `buildVariations` to one of them with `world.rng.int(0, n−1)` (EA `GameLogicRandomValue`, the logic stream), before any module is built. The draw happens only for templates that have variations (6 in stock, all Technicals), so it is hash-neutral for USA and China.

`content.isEquivalent(a, b)` (reskin parent, or build variation either way) backs the AI's `countOf` / `typeIds`. Production, rosters and the roster filter list the parent; the created object is a chassis. The roster filter accepts a chassis when its parent is listed.

### 5.2 Worker economy and stashes (A; AI branches C)

`ai.worker` is one component with two brains, each reusing the M5 implementations:
- **dozer:** `ai/dozer/controller.ts` tasks, the `dozerConstruct` button path and repair;
- **gatherer:** `supply/truck.ts` ferrying, with `MaxBoxes`, the action delays and `SupplyWarehouseScanDistance`.

**Arbitration (EA `WorkerAIUpdate`):**
- a pending dozer task wins;
- a forced-wanting worker (spawned by a stash) gathers until given an order;
- an idle worker becomes "bored" after `BoredTime` and repairs or gathers within `BoredRange`.

The worker carries the `dozer` and `harvester` kinds already, so `aiplayer` filters and the supply dock accept it. `ignoreDockingBones` on the stash is already honoured by `dock.supplyCenter` [unverified: A confirms with a vector].

The `mineClearingDetail` weapon set and `Command_DisarmMinesAtPosition` reuse the M6b dozer mine-clearing path. The worker shoes are `upgrade.locomotorSet` (registered).

**AI (C):** port EA's worker branches. The AI does not take a worker that is ferrying or forced-wanting for a dozer job (`AIPlayer.cpp:3226–3240`), and `selectTeamUnit` treats a worker as a dozer only when no gatherer is wanted (`:1124`).

### 5.3 Holes and rebuild (A)

- **`death.rebuildHole`** on die creates the hole as §3.2 says. It calls `World.transferName(dead, hole)` and the new `combat.transferAttackers(from, to)` (a P0 seam over every AI's attack target).
- **`rebuildHole`** keeps `{ workerId, reconstructingId, waitTicks, rebuildTemplate }`, all hashed. It spawns the worker through `World.create`, issues the dozer `construct` order with `reconstruct: true`, and sets `unselectable` on the worker and the `masked` status on the hole.
- **`masked`** means not selectable, not targetable (acquisition, AI victims, commands), not counted by AI conditions, and not drawn. EA hides it "so the focus is the reconstructing building" [unverified: whether EA also stops drawing it; the client hides it either way].
- The reconstructing site carries the status `reconstructing` and its producer is the hole. If the site dies, the hole unmasks and takes the attackers back.
- Holes have `mpCountForVictory`, so a GLA player with only holes is not defeated. `victory/` already reads that kind [verified, `victory/index.ts:27`].
- Booby traps on the dead building transfer to the site (`transferBombs`; C's sticky-bomb API).

### 5.4 Tunnels (P0 tracker, B module)

**`PlayerTunnels` (P0, real):** `{ tunnelIds[], contained[], containedSince: Map<id, tick> }` with:
- `capacity()` = `gameData.maxTunnelCapacity`;
- `onCreated`, `onDestroyed` (re-point "entered by", cave-in when the count reaches 0);
- `heal(framesForFull)`.

It is hashed only while non-empty, so it is hash-neutral for USA and China.

**`container.tunnel` (B)** is a contain that delegates to the tracker:
- `isValidContainerFor` checks the shared capacity;
- enter at any tunnel, exit at the tunnel ordered;
- heals at `TimeForFullHeal`;
- `onSelling` evacuates;
- `onCapture` (via `changeOwner`) moves the tunnel between trackers;
- registers on build complete, not at creation (`TunnelContain.cpp:416`).

Stealth riders are exposed on exit per `removeFromContain(…, exposeStealthUnits)`. Tunnel Defenders are the existing one-shot `spawn`. The Sneak Attack tunnel joins the same network.

### 5.5 Salvage (A)

`crate.salvage` is a crate collide on the M5 `crates/collide.ts` path with EA's order (§3.2):
- armour → `ARMORSET_CRATEUPGRADE_ONE` then `TWO` (armour flag + model condition);
- weapon → `WEAPONSET_CRATEUPGRADE_ONE` then `TWO` (weapon-set flag + model condition [unverified: where EA sets the weapon-set model condition; A checks `Object::setWeaponSetFlag`]);
- level → the M5 level-up;
- money → `rng.int(MinMoney, MaxMoney)`.

Chance draws use the logic stream in EA order. It emits `salvaged { id, kind }`. The weapon and armour sets already list the `crateUpgradeOne/Two` conditions (Scorpion, Marauder, Quad Cannon, Toxin Truck, Battle Bus).

### 5.6 Disguise and camouflage (C; perception rule in vision)

- **The stealth module gains the disguise state** `{ asTemplate, asPlayer, transitionTicks, toDisguise, halfway, disguised }`, hashed. `disguiseAsObject(target)` follows `StealthUpdate.cpp:939–982`.
- **Perception:** to a non-ally viewer, a disguised object is an object of `asPlayer` with `asTemplate`.
  - Vision's `sightOf` reports it to that viewer as the disguise. The snapshot carries `disguiseTemplate` and `disguisePlayer`.
  - `weapons.chooseFor` and auto-acquire treat it as `asPlayer`'s, so an enemy disguised as one of the viewer's own units is not attacked. EA: "so bombtrucks and stuff do not get foiled by this", `vision/stealth.ts:97`.
  - The AI's victim and value queries use the same view.
- **Reveal:**
  - when detected by a detector (`detected` status);
  - when within `revealDistanceFromTarget` (100) of its attack target;
  - when attacking.
  - The reveal runs the reveal transition.
- **Camouflage:** `upgrade.stealth` with `Upgrade_GLACamoNetting` (tunnels, Stinger Site, Stealth general's CC) and `Upgrade_GLACamouflage` (Rebels) is registered. A writes twins only.

### 5.7 Hijack, car bomb, sabotage (P0 seam, C modules)

- **P0 seam:** the `enterAndCollide { player, objects, target, kind }` command (`kind` = `hijack | carBomb | sabotage`). Its availability verdicts check:
  - the target relation (enemy for hijack and sabotage; neutral or ally for the car bomb);
  - `RequiredKindOf`;
  - not unmanned;
  - not under construction.

  The unit gets an `enter` AI goal with collide-on-contact (the M5 `contain/enter.ts` approach), and on contact the seam calls the object's `infiltrate.*` component. The new command actions `hijackVehicle`, `convertToCarBomb` and `sabotageBuilding` map onto it. EA's `contextModeCommand` targeting is the client's.
- **C's modules:**
  - **hijack:** `changeOwner(vehicle, hijacker.owner, 'hijack')`; the hijacker is contained as its pilot; `hijacker` ejects it when the vehicle dies, by parachute in the air.
  - **car bomb:** sets the vehicle's car-bomb weapon-set flag and destroys the terrorist. It checks the booby trap first.
  - **seven sabotage collides:** a power sabotage window on the player's energy (`powerSabotagedUntil`, in P0's player block), a cash transfer `steal`, a production pause via a timed `disabled: sabotaged`, power-slot resets through the kernel (`resetRecharge`), and the fake reveal.
- **`commandButtonHunt`** gains the enter-type buttons: it hunts the nearest valid target and issues the `enterAndCollide` command.

### 5.8 Booby traps (C)

The `boobyTrap` mode exists (`specialAbility/index.ts:228, 478`). C adds:
- the `boobyTrapped` status on the target;
- `checkAndDetonateBoobyTrap(victim)` in `specialAbility/boobyTrap.ts`, called from:
  - `contain/open.ts` on enter (an additive one-line edit);
  - capture and the other ability triggers;
  - the car bomb;
  - the target's death.

### 5.9 Mob (B)

The nexus already works as a continuous `spawn` with `initialBurst` (registered). B adds `mobMemberSlaved`: a slaved update whose master is the nexus, with catch-up, squirrel movement and the crisis bail-out. The nexus `onDamage` forwards to members per EA. The nexus is the selectable; orders to it move members.

The mob members' `aggregateHealth` and experience share use the `spawn` code that exists (`ocl/spawnSlaves.ts:245` notes the prone reaction as GLA's; there is no stock prone module, so it stays a no-op).

### 5.10 Combat Bike (B)

`container.riderChange` extends the transport contain with `Slots 1`. On enter, the rider's row sets:
- the `RIDERn` model condition;
- the `WEAPON_RIDERn` weapon-set flag;
- the `STATUS_RIDERn` status;
- the command set (`upgrade.commandSet` mechanism);
- the locomotor set (`Locomotor.setSet('sluggish')`, already ported as a set switch).

On exit it clears them and starts the scuttle timer. `KILL_PILOT` handles the bike case (§3.2). `InitialPayload` creates a Rebel inside.

### 5.11 Battle Bus (B)

- `body.undead`: the first lethal hit leaves 1 HP, then switches to second life (max health `SecondLifeMaxHealth`, `secondLife` armour flag, `SECOND_LIFE` model condition) and calls `slowDeath.battleBus` with the "start undeath" phase.
- `slowDeath.battleBus`:
  - throws the bus (physics impulse);
  - damages passengers by the percentage;
  - runs the OCLs;
  - leaves an immobile "bunker" whose passengers keep firing (`container.transport` passengers fire is ported).
  - The final death runs the `FINAL` OCL and destroys the empty hulk after the delay.

### 5.12 Kill pilot and re-crew (B; additive edits in `combat/body.ts`, `move/physics.ts`)

- **`killPilot`:**
  - on a vehicle that is not a rider bike: set `unmanned`, `changeOwner(…, neutral, 'sniped')`, idle the AI, and emit `vehicleSniped`;
  - on a bike: §5.10.
- **Re-crew:** in the physics collision pass, an `infantry` without `rejectUnmanned` that collides with an `unmanned` vehicle clears `unmanned`, sets `captured`, `changeOwner(vehicle, infantry.owner, 'recrew')`, transfers the name, and destroys the infantry.
- This also applies to the USA and China vehicles emptied by the Nuke Cannon's `neutronBlast`, which already sets `unmanned`. That is EA-correct, and a planned re-record (section 13).

### 5.13 GLA powers (A)

- **Scud Storm:** `ocl/runtime.ts` `runAttack` passes `numberOfShots` to the source's `attackPosition` (an additive edit, A's own commit). The structure fires 9 `ScudStormWeapon` shots; the missiles use `ai.missile` unchanged.
- **Sneak Attack:** the P0 `specialPowerConstruct` command validates placement against `referenceObject`'s footprint (the `dozerConstruct` checker) and calls the power slot's `initiate({ pos, yaw })`. `power.spawn` with `createAtLocation` runs `OCL_CreateSneakAttackTunnelStart`.
- **GPS Scrambler:** `grantStealth` (5.6's stealth grant) on `VEHICLE INFANTRY` of the owner inside the growing radius.
- **Cash Bounty:** `power.cashBounty` registers a passive power. On a `killed` event whose killer is the owner's and whose victim is an enemy's, it pays `bounty × victim cost` (EA `CashBountyPower::onKill` [unverified: whether structures count; A reads the source]). Only the highest owned level applies.
- **Already ported, twins only:** Anthrax (cargo plane `deliverPayload`, `DeliveryDistance 140`), Rebel Ambush 1–3 (`createObject` formation), Radar Van Scan (`RadarVanPing` with `dynamicShroudClearingRange` + detector), Emergency Repair.

### 5.14 Fake buildings, Demo Trap, Stinger Site (A)

- `upgrade.replaceObject` destroys the fake and creates the real template at the same place, owner and health ratio (EA `ReplaceObjectUpgrade.cpp`), keeping the selection.
- `demoTrap`: the mode switch is `switchWeapon` among the three slots (existing commands). Detonation is `fireWeapon` of the primary slot, plus a proximity scan on its rate.
- `productionExit.spawnPoint`: slaves exit at `SpawnPoint` bones. The importer reads the bone positions from the W3D, as M5-D2 did for dock bones.

### 5.15 AI completion (C, last)

**The 9 kinds** (vocabulary rows by D, sim kinds by C):
- `aiBuildTypeNearestTeam`: build the template nearest the team's centre, with the dozer placement search;
- `setRandomTimer` / `setRandomMsecTimer`: `ctx.rng`, the controller stream (the M6 deviation);
- `teamGuardInTunnelNetwork`: enter the nearest own tunnel, then guard from inside;
- `teamIncreasePriority`;
- `playerTriggeredSpecialPower` / `playerCompletedSpecialPower`: read the `specialPowerFired` and `specialPowerCompleted` events;
- `teamEnteredAreaEntirely`;
- `teamSomeHaveObjectStatus`.

**Also:**
- the worker branches of §5.2;
- holes in the base plan: a build-list entry whose structure is a hole is "being rebuilt" and is not re-queued (EA `AIPlayer` build-list check [unverified: C reads `AIPlayer::processBaseBuilding` for holes]);
- the GLA buttons of §3.4 through availability.

Everything stays a command (M6-D2), with the purity proxy and the command-replay test.

### 5.16 Live content (M7 registry)

New configs are `restart` by default, and a missing row is refused. One row is added: `gameData.maxTunnelCapacity`, **live**, read at the next enter (B), with a pickup test.

---

## 6. Ruleset and data: `gen.rules/5` (D; types in P0)

1. **Mappers for the 24 empty-config types of section 4** (`body.undead` is a key fix, item 2). Each has a literal test on a hand-written block. Bones: `SpawnPoint*` for `productionExit.spawnPoint`.
2. **Key fixes on registered types:**
   - the 8 `TransportContain` keys;
   - `UndeadBody.secondLifeMaxHealth`;
   - `gameData.maxTunnelCapacity`;
   - the weapon native `allowAttackGarrisonedBldgs` (the M6b bug).
   - Sound and FX keys go to the skin.
3. **Nine AI vocabulary rows** (§1 finding 3), each with a signature test. The `unsupported` ledger is empty for all 12 plans.
4. **Object natives:** `buildVariations` is already imported; the descriptor marks it used.
5. **`migrate-rules --to 5`** (`rules/migrateV5.ts`) re-runs the new mappers over the `unmapped` rows. It equals a fresh import byte for byte; without `--data`, bones are absent with a warning.
6. **Overlays:** `READ_FORWARD` gains `{ from: 4, to: 5 }`, and `^3` reads forward through both. The writers stay `>=3`. `MOVED_PATHS` stays empty.
7. **Roster:**
   - `scripts/make-roster.mjs --sides all` writes `content/rosters/zh-all-sides.json` (12 sides). It follows `specialPowerConstruct` (power + object), adds passive power templates from `power.*` components with no button (Cash Bounty), and expands build variations.
   - `zh-usa-china-m6b.json` stays for the M6b scenarios.
   - The game's default roster becomes the 12-side file; `?roster=m6b` and `?roster=core` remain.

Docs: `docs/formats/ruleset-v5.md`, `scenario-v5.md`, and the `overlay.md` note.

---

## 7. Client (D; the client half may go to `designer`, as M6b-D8)

All of it reads sim answers through the snapshot and `availability`, so a stub sim keeps it honest.

- **Setup:** 12 sides by faction label, plus "Random", drawn from the 12 with the setup RNG; EA offers Random (`GUIUtil.cpp:245`). Boss stays out.
- **GLA control bar:**
  - no power meter for a side with no energy objects;
  - the worker's real/fake toggle (the `objectUpgrade` buttons swap command sets);
  - Demo Trap mode buttons with the active one lit;
  - Bomb Truck upgrades;
  - Cash Bounty shown in the promotion panel as owned;
  - the Sneak Attack button enters a placement ghost of `GLASneakAttackTunnelNetwork` (the dozer placement UI, driven by `specialPowerConstruct`).
- **Tunnel panel:** a selected tunnel shows the player's whole network contents (portraits from the cameo book, count/max from the snapshot's tunnel block), with exit buttons per occupant and Evacuate. A unit entering any tunnel appears in every tunnel's panel.
- **Holes:** the hole object draws its model. A `masked` hole is not drawn and cannot be selected. The rebuilding site draws under construction; there is no separate rebuild bar, since EA shows the site's own construction progress.
- **Disguise:**
  - For an enemy viewer, the client draws `disguiseTemplate`'s model in `disguisePlayer`'s house colour.
  - For an ally viewer, it draws the disguise model in true colours (§3.2).
  - It cross-fades over the transition the snapshot reports, and selection survives the swap.
- **Enter-type cursors:** hijack, car bomb, sabotage, re-crew (infantry over an unmanned vehicle), booby trap and capture, with the verdict from `availability` (red when invalid). Unmanned vehicles draw grey (neutral colour), as EA does.
- **Salvage, rider and second-life visuals** follow from model conditions through the existing visual states (`ARMORSET_/WEAPONSET_CRATEUPGRADE_*`, `RIDER1..8`, `SECOND_LIFE`, `DISGUISED` are known conditions [verified, `importer/src/ini/conditions.ts`]), plus a pickup flash on `salvaged`.
- **GPS Scrambler** uses the existing stealth shimmer.

---

## 8. Phase-0 contracts

1. **Step 0:** M3b and projectile collision are in `main`. Every synthetic and zh scenario passes on a fresh v4 pack.
2. **Build-speed check (G-S1):** time a GLA Rebel and a GLA Barracks in the WebAssembly reference port (the M6b "fidelity layer 3" setup). Record the result in `docs/decisions.md`. If the port builds at full speed, stop and ask solar.io before any GLA timing scenario is written.
3. **`contracts.ts`:**
   - commands `enterAndCollide` (actions `hijackVehicle`, `convertToCarBomb`, `sabotageBuilding`), `specialPowerConstruct` and `specialPowerConstructShortcut`;
   - rejections `invalidTarget` (reused), `tunnelFull`, `notUnmanned`;
   - events `holeCreated`, `rebuildStarted`, `rebuilt`, `caveIn`, `salvaged`, `disguised`, `undisguised`, `hijacked`, `carBombMade`, `sabotaged`, `boobyTrapDetonated`, `riderChanged`, `vehicleSniped`, `recrewed`, `cashBounty`, `specialPowerCompleted` (if not already an event);
   - statuses `masked`, `reconstructing`, `disguised`, `boobyTrapped`, `captured`, `rider1..8`;
   - the disabled type `sabotaged`;
   - player fields `tunnels`, `powerSabotagedUntil`;
   - the `infiltrate` slot and `combat.transferAttackers`.
4. **Real code, not stubs:**
   - the build variations and `isEquivalent` of §5.1;
   - `PlayerTunnels` with its cave-in and heal vectors;
   - the `enterAndCollide` order up to the slot call;
   - `specialPowerConstruct` up to `slot.initiate`;
   - `transferAttackers`;
   - `powerSabotagedUntil` in `supplyRatio` (ratio 0 while sabotaged, `Energy.cpp:87`).

   Every type of section 4 is registered as a stub factory with its owner in the header, inert and reported once (the M6b pattern), and registered for `gen.rules/5` content only (`isV5Content`, the M6b-WP-C rule).
5. **Content and packs:**
   - `gen.rules/5` types and descriptors (D refines with a note);
   - `gen.scenario/5` with new checks, each with a failing runner case:
     - `contained { ref, in: ref | 'tunnels', is, atTick }`;
     - `tunnel { player, count | max, atTick }`;
     - `disguise { viewer, ref, as: template | null, atTick }`;
     - `setFlag { ref, set: 'weapon' | 'armor', flag, is, atTick }`;
     - `rider { ref, template | null, atTick }`;
     - `exists { template, player, count | min | max, atTick }`;
   - the converters.
6. **Snapshot v5:**
   - objects gain `disguiseTemplate u16` and `disguisePlayer u8` (0 = none) and a `masked` flag; masked objects are omitted for non-owners;
   - the player block gains `tunnel { count, max, ids[] }`.
   - Ghost and viewer rules are unchanged.
7. **Roster and fixtures:**
   - `make-roster.mjs --sides all` and `content/rosters/zh-all-sides.json`, with the CLI and worker on it;
   - `fixture:gla` (synthetic, literal values):
     - a worker and a stash with one supply source;
     - a structure with a hole;
     - two tunnels;
     - a salvager and a salvage crate;
     - a disguiser and an enemy vehicle;
     - a booby-trappable building;
     - a rider bike;
     - an undead bus;
     - a mob nexus;
     - a sniper with a `killPilot` weapon;
     - a fake building;
     - a fixture AI plan using the nine kinds.
8. **Manifest:** `packages/sim/src/parts/glaManifest.ts` (a row per type: owner, file, spec page) and `parts/gla{A,B,C}.ts` fragments, with `tests/parts/glaManifest.test.ts`.
9. **Hashes:** **no re-record in phase 0.** All new state is written only when present, and the v5 factories register on v5 content only. Every zh hash recorded on the v4 pack must still match on a fresh v4 pack, and the zh suite must pass unchanged on a fresh v5 pack before any package merges.
10. **Docs:** this plan as `docs/plans/milestone-gla.md`, the ADRs of section 15, and stub spec pages.

---

## 9. Gate scenarios and evidence

Every number in a zh scenario comes from the INI through `iniOracle.ts`. P0 adds readers for holes, tunnels, salvage, sabotage, riders, the worker, the undead body and cash bounty, sharing no code with the importer. Each description states its arithmetic. A generator per package writes them: `scripts/make-gla-{a,b,c,d}-scenarios.mjs`. Synthetic twins (`synthetic/gla-*`) on `fixture:gla` come first.

**Mechanisms.** Rows marked * assume G-S1 "as written": every GLA build time ×2.

| Scenario | Owner | Expectation (from data) |
|---|---|---|
| `zh/gla-a-worker` | A | a worker builds a Barracks in 10 s × 30 × 2* = 600 ticks; idle, it gathers from a supply source and deposits `valuePerSupplyBox × MaxBoxes` per trip; with Worker Shoes it is faster (locomotor speed ratio) |
| `zh/gla-a-stash-free-worker` | A | a new Supply Stash spawns one free worker that starts gathering with no order |
| `zh/gla-a-hole-rebuild` | A | a destroyed Barracks leaves `GLAHoleBarracks` with 500 HP (`holeCreated`); a worker appears at +600 ticks (20,000 ms); the site completes at +600 + 600*; hole and worker are gone (`rebuilt`); the player is never defeated while the hole stands |
| `zh/gla-a-hole-regen`, `-hole-killed` | A | a damaged hole heals 0.5 % × 500 per second; a hole destroyed before its worker spawns leaves nothing |
| `zh/gla-a-salvage` | A | a Technical kills an enemy vehicle → a `SalvageCrate` (killer `salvager`, `SCIENCE_GLA`); pickups 1 and 2 give `WEAPONSET_CRATEUPGRADE_ONE` then `TWO` (100 %); the third gives a level or 25–75 money; a Battle Bus gets armour first |
| `zh/gla-a-fake-buildings` | A | a Fake Barracks costs 125; `Upgrade_BecomeRealGLABarracks` replaces it with a `GLABarracks` (`exists`), same health ratio; Detonate fires `SuicideWeapon` |
| `zh/gla-a-demo-trap` | A | proximity mode detonates within 40 of an enemy tank; manual mode does not; killing it detonates it |
| `zh/gla-a-stinger-site` | A | 3 Stinger soldiers at the `SpawnPoint` bones; a dead one is replaced after 900 ticks |
| `zh/gla-a-scud-storm` | A | ready 9,000 ticks after completion (300,000 ms); exactly 9 missiles launched; ready again 9,000 after firing; public timer seen by the enemy |
| `zh/gla-a-sneak-attack`, `-gps-scrambler`, `-cash-bounty`, `-anthrax`, `-ambush-1..3`, `-radar-van-scan` | A | the tunnel appears 150 ticks after the start object and joins the network; the stealth radius grows 20 → 100 at 10 per second; a kill pays 5/10/20 % of its cost; payload at `DeliveryDistance 140`; 4 rebels at level 1 (data for 2 and 3); the reveal radius |
| `zh/gla-a-upgrades` | A | Camo Netting stealths a tunnel 75 ticks (2,500 ms) after the upgrade; Camouflage Rebels; Fortified Structure armour; AP Bullets and AP Rockets bonuses; Junk Repair heals |
| `zh/gla-b-tunnel` | B | 10 units fill two tunnels together; the 11th is refused `tunnelFull`; a unit entering tunnel 1 exits at tunnel 2; a damaged occupant is full after 150 ticks; destroying tunnel 1 keeps them; destroying tunnel 2 kills all (`caveIn`) |
| `zh/gla-b-combat-bike` | B | the bike starts with a Rebel (`RIDER2`, `GLARebelBikerMachineGun`); swapping to Kell gives the sniper set and his command set; a Terrorist rider switches to `sluggish`; an empty bike topples after 45 ticks |
| `zh/gla-b-battle-bus` | B | at 0 HP the bus enters second life with 650 HP and the structure armour (`SECOND_LIFE`); passengers take 50 % of the throw damage; the second death destroys the hulk after 30 ticks |
| `zh/gla-b-kell-snipe` | B | Kell's snipe makes a Crusader `unmanned` and neutral (`vehicleSniped`); a Rebel walking into it re-crews it (`owner`, `recrewed`) and is removed; a sniped moving bike dies |
| `zh/gla-b-mob` | B | the nexus produces 5 at once, then up to 10, one per exit delay; members stay within 40 of the nexus while it moves; Arm the Mob switches their weapon |
| `zh/gla-b-toxin-truck` | B | after 4 sprayer shots a poison field appears, lifetime 10,000 ms per second fired, capped at 180,000 ms |
| `zh/gla-b-transport-keys` | B | Technical and Battle Bus riders exit aggressive; the bus passes weapon bonuses to passengers |
| `zh/gla-c-disguise` | C | a Bomb Truck disguises as a Crusader: from 60 ticks the enemy viewer sees `as: AmericaTankCrusader` with the USA player, and enemy units do not auto-acquire it; within 100 of its target, or when a detector scans, it is revealed (reveal 30 ticks) |
| `zh/gla-c-booby-trap` | C | a Rebel traps a neutral building; an enemy Ranger entering it detonates the trap (`boobyTrapDetonated`, `BoobyTrapDetonationWeapon` damage after armour) |
| `zh/gla-c-hijack` | C | a Hijacker enters an enemy Crusader: owner changes (`hijacked`); the vehicle dies and the hijacker is ejected alive |
| `zh/gla-c-car-bomb` | C | a Terrorist enters a neutral civilian car: the car gets the car-bomb weapon, the terrorist is gone |
| `zh/gla-c-sabotage-*` (7) | C | power plant: the enemy's build rate drops to the no-power rate for 900 ticks; supply centre: 1,000 moves to GLA (`steal`); war factory: production paused 900 ticks; internet centre: 450; command centre and superweapon: power timers reset to full reload; fake building: revealed and destroyed |
| `zh/gla-d-generals` | D | Demo Suicide Bomb: a Demo Rebel's death fires the suicide weapon after the upgrade; Demo Kell's remote charges; the Stealth Rebel is stealthed at creation; Toxin Anthrax Gamma weapons |

**AI.**
- `synthetic/gla-ai-kinds`: each of the nine kinds on the fixture plan with a pinned outcome.
- `zh/gla-ai-tunnel-guard`: a GLA team guards from inside a tunnel.
- `zh/gla-ai-disguise`: the AI disguises its Bomb Truck on the nearest enemy vehicle type.
- `zh/gla-ai-worker-split`: the AI keeps gatherers gathering while a worker builds.
- **12 pairings** `zh/gla-ai-<a>-vs-<b>`, Normal against Normal on Tournament Desert, up to 72,000 ticks. Each GLA side plays three games, every one of the 8 USA and China sides appears once, GLA-vs-GLA twice, and two pairings have GLA in seat 2:
  - `gla-vs-usa`, `gla-vs-china`, `gla-vs-toxin`
  - `demo-vs-airforce`, `demo-vs-tank`, `demo-vs-stealth`
  - `stealth-vs-laser`, `stealth-vs-infantry`
  - `toxin-vs-superweapon`, `toxin-vs-nuke`
  - `usa-vs-gla` (GLA at start 2), `china-vs-demo`

  They are bounded like M6b-D7:
  - both sides buy a science, fire a power by tick 54,000, and launch at least 2 waves;
  - the GLA side builds at least one tunnel and has at least one hole rebuilt or a worker gathering at tick 18,000;
  - no `aiUnsupported` from a supported kind; no component throws; no `unportedComponent` for a section 4 type;
  - determinism Node ×2, the first 18,000 ticks in Chrome for two pairings, and `--replay` for two.
  - The tick budget is recorded per pairing (target mean ≤ 4 ms, p95 ≤ 12 ms [unverified with GLA's mob, tunnels and spawners]).

**Browser gate (phase 2, Agent Brave, QA ports 7120–7139).**
1. The setup lists 12 sides and Random.
2. GLA against a Medium USA AI on Tournament Desert:
   - the worker builds Stash, Barracks and Arms Dealer, and the free worker gathers;
   - build two tunnels; move a squad in at one and out at the other; the panel shows shared contents;
   - Sneak Attack with its placement ghost;
   - a Rebel booby-traps a civilian building and captures an Oil Derrick;
   - a Bomb Truck disguises (the debug viewer switch shows it as USA to the AI player);
   - a Technical picks up two salvage crates (the model changes);
   - destroy own Barracks with `debug.damage` and watch the hole and rebuild;
   - swap Combat Bike riders;
   - fire the Scud Storm and watch the enemy timer;
   - Kell snipes a vehicle and a Rebel re-crews it.
3. `?autopilot=hard` plays to `gameOver`.
4. Stealth vs Toxin and Demo vs Nuke for five minutes each with autopilot, with screenshots.
5. The recorded command log replays headless to the same hash.
6. Console clean, tabs claimed and closed. solar.io then plays for the feel check.

**Acceptance criteria (gate):**
1. `npm run scenario -- packages/sim/scenarios/synthetic` passes every scenario (M4 to GLA).
2. `GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS"` passes every zh scenario on the v5 pack, including the 12 pairings and the 16 M6b pairings.
3. `threat-command import --profile stock` writes `gen.rules/5` with 0 unaccounted and 0 unresolved. None of section 4's types has an empty config on the closure. All 12 AI plans have an empty `unsupported` ledger. `migrate-rules --to 5 --data` equals a fresh import.
4. A runtime census emits 0 `unportedComponent` for the 236 GLA closure objects: the 12 pairings plus a spawn-every-closure-object scenario.
5. Every new component has `docs/components/<name>.md` with vectors a test reads. Each package's named mutations fail their tests (section 10).
6. The browser walkthrough is done with screenshots, and the Chrome hashes equal headless.

---

## 10. Mutations that must make named tests fail

| # | Owner | Mutation | Must fail |
|---|---|---|---|
| 1 | P0 | Build variations not drawn (always the parent) | variation vector; `gla-a-salvage` (the Technical's chassis id) |
| 2 | P0 | Tunnel capacity per tunnel instead of shared | tracker vector; `gla-b-tunnel` 11th refused |
| 3 | P0 | Cave-in on the first tunnel destroyed | `gla-b-tunnel` |
| 4 | P0 | Power sabotage ignored by `supplyRatio` | `gla-c-sabotage-power` build tick |
| 5 | A | Hole spawns the worker at once (no `WorkerRespawnDelay`) | `gla-a-hole-rebuild` worker tick |
| 6 | A | Hole not masked while rebuilding (still targetable) | hole vector (acquisition skips it) |
| 7 | A | Salvage gives money before the weapon upgrade | `gla-a-salvage` |
| 8 | A | Worker takes the AI's dozer job while ferrying | `gla-ai-worker-split` |
| 9 | A | Scud Storm fires one shot (ignores `numberOfShots`) | `gla-a-scud-storm` 9 missiles |
| 10 | A | Cash Bounty pays at every level at once | `gla-a-cash-bounty` |
| 11 | B | Tunnel heal per frame ignores the full-heal time | `gla-b-tunnel` full at 150 |
| 12 | B | Rider swap keeps the old weapon-set flag | `gla-b-combat-bike` |
| 13 | B | Undead body dies on the first lethal hit | `gla-b-battle-bus` |
| 14 | B | Re-crew keeps the vehicle neutral | `gla-b-kell-snipe` owner |
| 15 | B | Mob members ignore `MustCatchUpRadius` | `gla-b-mob` |
| 16 | C | Disguised truck is attacked by enemy auto-acquire | `gla-c-disguise` |
| 17 | C | Detector does not reveal the disguise | `gla-c-disguise` reveal tick |
| 18 | C | Booby trap not checked on garrison enter | `gla-c-booby-trap` |
| 19 | C | Hijack refuses enemy vehicles (relation inverted) | `gla-c-hijack` |
| 20 | C | Supply sabotage steals from the wrong player | `gla-c-sabotage-supply` |
| 21 | C | `setRandomTimer` draws from the logic stream | purity proxy, `gla-ai-kinds` |
| 22 | D | A v5 mapper leaves a consumed key in `unmapped` | mapper test; `gla.real` row |
| 23 | D | `allowAttackGarrisonedBldgs` mapped false | garrison estimate vector; Dragon twin |
| 24 | D | The enemy client draws the true model of a disguised object | protocol test (template field) |
| 25 | D | The tunnel panel shows only the selected tunnel's occupants | client model test |

Equivalent mutants to state, not count: `ScuttleStatus` other than `TOPPLED` (no stock case); `HealthRegen%PerSec` on the bike (0 in stock).

---

## 11. Work packages

Four coders after phase 0, on the files of 11.1. **Merge early**, each with a first slice in its first day:
- **D:** `gen.rules/5` with the hole, tunnel, rider and worker configs;
- **A:** a fixture hole that spawns a worker and rebuilds;
- **B:** a fixture unit entering one tunnel and exiting the other;
- **C:** a fixture Bomb Truck disguised to the enemy viewer.

### 11.1 File layout and owners (P0 creates every new file as a stub)

```
content/rosters/zh-all-sides.json, scripts/make-roster.mjs                                     P0
packages/packs/src/{rules.ts, simComponentsV5.ts, simScenario.ts, migrateOverlay.ts}              P0 types → D (rules), P0 (scenario)
packages/importer/src/rules/map/components/gla*.ts, rules/map/skirmishAi/vocabulary.ts (9 rows),
  rules/map/{gameData,weapons}.ts (key fixes), rules/bones.ts (SpawnPoint), rules/migrateV5.ts        D
packages/importer/tests/realdata/{gla.real.test.ts, oracle/iniOracle.ts additions}               P0 oracle readers, D tests
packages/sim/src/
  contracts.ts, core/*, content/*, snapshot/*, scenario/*, parts/{index,glaManifest}.ts,
  commands/availability.ts, player/tunnels.ts, contain/enterCollide.ts, power/construct.ts       P0, orchestrator afterwards
  ai/worker/**, rebuild/** (hole, exposeDie), upgrades/replaceObject.ts, crates/salvage.ts,
  power/modules/cashBounty.ts, production/spawnPointExit.ts, demoTrap/**, stealth/grant.ts,
  ocl/runtime.ts (runAttack shots, additive), parts/glaA.ts                                       A
  contain/{tunnel,riderChange}.ts, contain/open.ts (transport keys; booby-trap hook line is C's),
  combat/{undeadBody,battleBusDeath}.ts, mob/**, fire/afterCooldown.ts, pilot/killPilot.ts,
  combat/body.ts + move/physics.ts (killPilot and re-crew, additive), parts/glaB.ts                  B
  vision/stealth.ts (disguise), vision/disguise.ts, specialAbility/{index,boobyTrap}.ts,
  infiltrate/** (hijack, carBomb, sabotage ×7), ai/commandButtonHunt.ts, parts/glaC.ts               C
  aiplayer/**                                                                                     C (after its modules)
packages/client/**, apps/game/**                                                                  D (client half may go to designer)
tests: by directory of the owner; tests/fixtures/gla.ts P0, gla{A,B,C,D}.ts per package (add-only)
scenarios: synthetic/gla-{a,b,c,d}-*, zh/gla-{a,b,c,d}-*, zh/gla-ai-* (C)
docs/components/*.md by component owner; docs/formats/{ruleset-v5}: D; scenario-v5: P0
```

**No file has two owners.** The additive edits are each in their own commit with a one-line note:
- B's in `combat/body.ts` and `move/physics.ts`;
- B's transport keys in `contain/open.ts`, plus C's single booby-trap hook line there (B merges first, and C rebases the one line);
- A's in `ocl/runtime.ts`.

Nothing touches `path/*`, `combat/projectiles/*`, `ai.missile` or `projectileStream`.

### Phase 0 (orchestrator or one coder, ≈ 7)

Section 8, steps 1–10. Done condition:
```bash
npm run typecheck && npx vitest run packages/sim packages/packs packages/importer --reporter=json --outputFile=.scratch/p0.json \
 && node scripts/assert-test-count.mjs .scratch/p0.json <count at P0 start + 70> \
 && npm run scenario -- packages/sim/scenarios/synthetic \
 && GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh --packs "$GEN_PACKS_V4" \
 && node scripts/make-roster.mjs --sides all --packs "$GEN_PACKS_V4" --check \
 && npm run overlay -- validate content/overlays/m7-gate.json && npx vite build apps/game --logLevel error
```
The v4 zh run must pass with the recorded hashes unchanged (no re-record in P0).

### WP-A: workers, holes and the GLA base (≈ 22.5)

- **Provides:** `ai.worker`; holes and rebuild; fake buildings; salvage; Cash Bounty; Stinger spawn points; the Demo Trap; GPS Scrambler; the Scud Storm shot count; Sneak Attack; the ported-power and upgrade twins; specs.
- **Consumes:** P0's `specialPowerConstruct`, `transferAttackers` and the scenario checks; D's v5 configs (fixture literals until then); C's sticky-bomb transfer (stub = no-op).
- **Order:** holes (first slice) → worker → salvage and fakes → Stinger, Demo Trap → powers → twins.

Sizes: worker 4, holes 4, fakes 1.5, salvage 1, Cash Bounty 1, spawn point 1, Demo Trap 1, GPS 1, Scud 1, Sneak Attack 1.5, twins 2.5, specs and scenarios 3.

Acceptance:
1. `gla-a-hole-*` pass; mutations 5 and 6 fail.
2. `gla-a-worker`, `-stash-free-worker` pass; mutation 8 fails (with C's AI branch).
3. `gla-a-salvage` and `-fake-buildings` pass; mutation 7 fails.
4. `gla-a-scud-storm`, `-sneak-attack`, `-cash-bounty` and the other power twins pass; mutations 9 and 10 fail.

```bash
npm run typecheck && npx vitest run packages/sim/tests/{worker,rebuild,crates,power,production,demoTrap,stealth} --reporter=json --outputFile=.scratch/a.json \
 && node scripts/assert-test-count.mjs .scratch/a.json <A start + 120> && npm run scenario -- packages/sim/scenarios/synthetic/gla-a-*.json
# integration: GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh/gla-a-*.json --packs "$GEN_PACKS"
```

### WP-B: containers, riders and transports (≈ 17)

- **Provides:** tunnels; the Combat Bike; the Battle Bus; the transport keys; the mob; Toxin puddles; kill pilot and re-crew; specs.
- **Consumes:** the P0 tracker; `changeOwner`; D's configs.
- **Order:** tunnel (first slice) → kill pilot and re-crew → rider change → bus → transport keys → mob → puddles.

Sizes: tunnel 3, rider 2.5, transport 1.5, bus 2, mob 2.5, puddles 1, kill pilot 1.5, specs and scenarios 3.

Acceptance:
1. `gla-b-tunnel` passes; mutations 2, 3 and 11 fail.
2. `gla-b-kell-snipe` passes; mutation 14 fails.
3. `gla-b-combat-bike` and `-battle-bus` pass; mutations 12 and 13 fail.
4. `gla-b-mob`, `-toxin-truck`, `-transport-keys` pass; mutation 15 fails.

```bash
npm run typecheck && npx vitest run packages/sim/tests/{contain,combat,mob,fire,pilot,move} --reporter=json --outputFile=.scratch/b.json \
 && node scripts/assert-test-count.mjs .scratch/b.json <B start + 110> && npm run scenario -- packages/sim/scenarios/synthetic/gla-b-*.json
```
(The start count includes the existing contain, combat and move tests, which must still pass.)

### WP-C: deception and infiltration, then AI completion (≈ 24)

- **Provides:** disguise; booby traps; hijack; car bomb; the seven sabotage collides; enter-type hunts; then the nine AI kinds, the worker branches, holes in the base plan, the GLA buttons, the 12 pairings, and the AI scenarios.
- **Consumes:** P0's `enterAndCollide` and `powerSabotagedUntil`; A's worker (stub until A); B's tunnel (stub = refuse) for `teamGuardInTunnelNetwork`; D's vocabulary rows.
- **Order:** disguise (first slice) → booby trap → hijack, car bomb → sabotage → hunt buttons → AI.

Sizes: disguise 3, ability modes and booby trap 2, hijack 2, car bomb 1, sabotage 3, hunt 1, specs and scenarios 3, AI 9.

Acceptance:
1. `gla-c-disguise` passes; mutations 16 and 17 fail.
2. `gla-c-booby-trap`, `-hijack`, `-car-bomb` pass; mutations 18 and 19 fail.
3. Every `gla-c-sabotage-*` passes; mutation 20 fails.
4. `synthetic/gla-ai-kinds` and the `zh/gla-ai-*` scenarios pass; mutation 21 fails.
5. All 12 pairings reach the bounds, with the tick budget recorded.

```bash
npm run typecheck && npx vitest run packages/sim/tests/{vision,specialAbility,infiltrate,ai,aiplayer} --reporter=json --outputFile=.scratch/c.json \
 && node scripts/assert-test-count.mjs .scratch/c.json <C start + 140> && npm run scenario -- packages/sim/scenarios/synthetic/gla-c-*.json packages/sim/scenarios/synthetic/gla-ai-*.json
# integration: GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh/gla-c-*.json packages/sim/scenarios/zh/gla-ai-*.json --packs "$GEN_PACKS"
```

### WP-D: importer v5, then the client (≈ 21)

- **Provides:** section 6 (the importer merges on day 1); the section 7 client; `ruleset-v5.md`; `zh/gla-d-generals`.
- **Consumes:** P0 types; A, B and C commands, all through availability, so stubs suffice.

Sizes: mappers 5.5, key fixes 1, vocabulary 1, migrate and validator 1.5, oracle readers 1.5, docs 0.5 (importer 11); client 10.

Acceptance:
1. A literal mapper test for every v5 type; mutations 22 and 23 fail; the real import is clean; all 12 `unsupported` ledgers are empty; `migrate-rules --to 5 --data` equals a fresh import.
2. Client model tests cover:
   - the 12-side setup and Random;
   - the tunnel panel (mutation 25);
   - disguise rendering (mutation 24);
   - masked holes;
   - enter cursors;
   - the Sneak Attack ghost;
   - the GLA bar with no power meter.

   Counts are asserted.

```bash
npm run typecheck && npx vitest run packages/importer/tests/rules packages/packs/tests packages/client apps/game/tests --reporter=json --outputFile=.scratch/d.json \
 && node scripts/assert-test-count.mjs .scratch/d.json <D start + 90> \
 && GEN_ZH_DATA="$ZH" GEN_REAL_REQUIRED=1 npx vitest run packages/importer/tests/realdata/{rules,ai,m6b,gla}.real.test.ts \
 && npx vite build apps/game --logLevel error && curl -sfk -o /dev/null https://<host>:7111/
```

### Phase 2: integration (orchestrator plus one coder, ≈ 4)

1. Merge in this order: D importer → the A, B and C first slices → the rest → C's AI last.
2. Run a fresh v5 import. Then make the two planned re-records (section 13), each in its own commit listing the scenarios that moved and why.
3. Run every zh scenario and the 12 + 16 pairings; record the bounds once with a reason; check the Chrome hashes.
4. Do the walkthrough. Regenerate the inventory and `MODULE_MAP` statuses.
5. Fidelity layer 3: one side-by-side GLA game in the reference port, comparing the first worker, the first tunnel and the Scud timer.
6. Reconcile the docs after merging and deploying.

### Order, overlap and sizes

```
P0 ─┬─> D importer v5 ─merge─> D client ───────────────────────────────┐
    ├─> A holes ─merge─> worker ─> salvage/fakes ─> powers ─> twins ────┤
    ├─> B tunnel ─merge─> kill pilot/re-crew ─> bike ─> bus ─> mob ──────┼─> phase 2
    └─> C disguise ─merge─> booby/hijack/car bomb ─> sabotage ─> AI ────┘
```

- **Totals:** P0 7 + A 22.5 + B 17 + C 24 + D 21 + integration 4 ≈ **96**.
- **Long poles:** C (its AI comes last) and A. When B finishes, the orchestrator hands it C's `teamGuardInTunnelNetwork` and the tunnel scenarios of the AI, which are B's mechanics.
- **Rollback:** each package reverts as one merge. `gen.rules/5` is a new output with a converter, and v4 packs keep working.

---

## 12. Cross-cutting concerns

- **Determinism:**
  - hashed in id and player order: the tunnel tracker, hole state, the disguise state, rider state, the mob link, the sabotage windows, `boobyTrapped` and the build-variation draw;
  - all new state is written only when present;
  - logic-stream draws are ported one for one at EA's sites (variation, salvage chances, money);
  - AI draws (`setRandomTimer`) come from `ctx.rng`.
- **Purity:** `@threat-command/sim/src` stays pure; the purity proxy covers the nine AI kinds.
- **Performance:**
  - the tunnel heal runs once per tracker per update, not per tunnel;
  - the Demo Trap and booby-trap scans use partition queries on their rate;
  - mob catch-up runs on the slaved update rate;
  - mean and p95 per tick are recorded for the 12 pairings.
- **Observability:**
  - every mechanism of section 3.2 emits an event;
  - `aiDebug` shows the worker split, holes being rebuilt and tunnel occupancy;
  - the import ledger must be empty;
  - the runtime census reports `unportedComponent` once per type.
- **Security, infrastructure, secrets, auth, LLM:** unchanged (M4 D12). Dev only on crichton:
  - ports 7100/7101 and 7110/7111 live, QA on 7120–7139, no new ports;
  - no secrets, no Supabase, no OpenRouter, no prod;
  - `./deploy-dev.sh --restart-only` after the client merge, then curl both front doors;
  - no EA data committed: the roster is ids only, and scenarios carry hand-typed derived numbers.

---

## 13. Risks and trade-offs

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| G-S1: the literal 0/0 energy rule halves every GLA build; if the real game does not, every GLA timing and the AI's tempo are wrong | Medium / high | Phase 0 step 2 measures it in the reference port before any GLA timing scenario; scenarios state the factor in their description |
| Disguise touches vision, targeting and the AI's victim queries, three owners' code paths | Medium / high | One perception function (`vision/disguise.ts`, `viewAs(viewer, obj)`) that the others call; C's first slice; mutation 16 |
| The worker's two brains fight over one object | Medium / medium | Arbitration ported from `WorkerAIUpdate` as a state table with a vector per transition; mutation 8 |
| Tunnels interact with sell, capture, stealth and cave-in | Medium / medium | Tracker in P0 with its vectors; one scenario per path |
| Planned re-records: (a) the `allowAttackGarrisonedBldgs` mapping fix changes Ranger flash-bang and Dragon Tank targeting of garrisons; (b) the re-crew lets infantry take neutron-emptied vehicles | High / low | Each is one integration commit listing the moved scenarios with the reason, proven by reverting the single change (the M6b `ejectPilot` method) |
| GLA pairings stall (tunnels and holes prolong games) | Medium / low | Behavioural bounds, recorded once with a reason; a stall is reported, never widened |
| `contain/open.ts` is touched by B and C | Low / low | B merges first; C's single line rebases |

**Alternatives considered:**
- *Add the GLA configs to `gen.rules/4` as optional fields* vs *`gen.rules/5`* (chosen). The descriptors are strict, `container.transport` and `body.undead` gain fields that USA and China also carry, and every milestone so far bumped with a converter, so a bump keeps v4 packs valid and the meaning explicit.
- *A tunnel as a normal container per building* vs *a per-player tracker* (chosen). EA's capacity, heal and cave-in are per player; per-building containers would be wrong for every multi-tunnel case.
- *Port `ProneUpdate` and `MobNexusContain` because the brief names them* vs *skip them* (chosen). No stock object uses them, so no scenario could prove them; they are noted, not built.
- *A fifth seat for the client* vs *D's second half* (chosen). The brief fixes four coders; the client may still go to `designer` on the same files (M6b-D8).
- *16 or more pairings* vs *12* (chosen). The 12 cover every side at least once and GLA-vs-GLA twice, at about 1.5 min of CPU each.

---

## 14. What remains after GLA for a "complete" game

Sizes are M2 agent-days [est], from the EA source sizes measured this session [verified LOC] and the M7 §16 table.

| Order | Item | Size [est] | Basis |
|---|---|--:|---|
| — | **M3b bridges and roads** (in flight) | 8–10 | M7 §16 |
| — | **M8 Drone Operator** (owned by another session) | 15–20 | M7 §16; the `spawnCountUpgrades` hook exists |
| 1 | **Look pass (≈ 40–45 total):** | | |
| | particle systems and FX lists: importer to the skin + runtime | ≈ 14 | `ParticleSys.cpp` 3,442, `W3DParticleSys` 388, `FXList` 877 |
| | shadows: projected decal shadows first; volumetric optional | 4 | `W3DProjectedShadow` 2,483 (`W3DVolumetricShadow` 4,099 left out) |
| | water reflections, sparkle and sky | 5 | `W3DWater` 3,514 |
| | treads, wheels and turret procedural motion | 4 | `W3DTankDraw` 452, `W3DTruckDraw` 685, `W3DTankTruckDraw` 787 |
| | terrain tracks | 2 | 979 |
| | laser, rope and tracer draws | 2 | 469 + 296 + 199 |
| | debris | 1 | 332 |
| | weather and snow | 1 | 575 |
| | muzzle flashes when firing | 1 | — |
| | the M6b stand-ins: parachutes, particle-cannon beam, neutron rings, EMP sphere, Spectre reticle | 3 | — |
| | GLA FX the client draws as stand-ins here: disguise shimmer, Sneak Attack shockwave, GPS radius | 1 | — |
| 2 | **Original `.wnd` UI and shell menus:** `ControlBar.wnd` (M5-S2, 4–6); the `.wnd` layout and gadget renderer; the main menu, skirmish setup, options, load and score screens from `WindowZH.big.bak` | ≈ 14–18 | `GameWindowManager` 4,099, `…Script` 2,893, `ControlBar` 3,771 + 1,541, `SkirmishGameOptionsMenu` 2,167, `ScoreScreen` 2,578; larger than M7's 10–12 because the gadget renderer and fonts were not counted |
| 3 | **Music:** `Music.ini` playlists (shell, in-game, per faction), crossfade, volume | ≈ 2 | the audio pipeline exists (M6-D6) |
| 4 | **Audio links:** `VoiceSelect` / `SoundDie` / `FireSound` / EVA events from the skin instead of the naming convention (`TASKS.md` M6 follow-up) | ≈ 3 | — |
| 5 | Overlay import into Forge (M7 §16 item 9) | 4–6 | — |

**Total after GLA:** ≈ 66–80, plus M3b and M8 (≈ 23–30). Non-goals stay as they are: campaign (≈ 40–60) and multiplayer (≈ 20–30).

---

## 15. Decisions

### For the orchestrator (recommendations)

| # | Question | Recommendation |
|---|---|---|
| G-D1 | `gen.rules/5` with `migrateV5`; `gen.scenario/5`; snapshot v5; overlays read forward `^4 → ^5`; writers stay `>=3` | **Accept** |
| G-D2 | The tunnel tracker, build variations, `enterAndCollide`, `specialPowerConstruct`, `transferAttackers` and power sabotage are real code in P0 | **Accept** (several packages need each) |
| G-D3 | GLA factories register on v5 content only; P0 has no re-record | **Accept** (the M6b WP-C rule) |
| G-D4 | Two planned re-records at integration (`allowAttackGarrisonedBldgs` fix, the re-crew), each a single commit with its moved scenarios | **Accept** |
| G-D5 | `ProneUpdate` and `MobNexusContain` are not built (no stock user) | **Accept** |
| G-D6 | 12 pairings as listed in section 9 | **Accept** |
| G-D7 | The 12-side roster becomes the game's default; `?roster=m6b` / `core` remain | **Accept** |
| G-D8 | The client half of WP-D may go to `designer` on the same files | **Accept** if a seat is free |

### For solar.io

| # | Question | Default |
|---|---|---|
| **G-S1** | EA's code builds everything at half speed for a player with no power plants and no consumers (M5-S1). GLA never has power, so as written **every GLA unit and building takes twice its listed time**: a Rebel takes 10 s, a Scud Storm 120 s. Is that what the real game does? | **As written**, checked in phase 0 against the reference port. If the port builds GLA at full speed, the build pauses for solar.io. A 30-second stopwatch on a GLA Rebel in solar.io's own install would settle it outright |

Nothing else needs solar.io. The Boss general is out because EA itself locks it out of the skirmish list.

---

## 16. Not in this milestone

- Prone infantry and the mob nexus contain (no stock user).
- The campaign `GC_*` objects and the Boss general.
- The look pass, the `.wnd` UI, music (section 14).
- Bridges, roads and trains (M3b).
- M8.
- Campaign and multiplayer.

---

## 17. Architecture verdict

**Safe to start with caveats.**

- **Verified:**
  - the roster and closure;
  - the 25 unregistered types and the 6 partial ones, by running the registry against the real content;
  - the 9 unsupported AI kinds and the full coverage of the other kinds;
  - the EA rules behind holes, tunnels, salvage, disguise, booby traps, kill pilot and re-crew, the Battle Bus and the build variations, with file and line;
  - the `allowAttackGarrisonedBldgs` seam bug.
- **The four packages** own disjoint files, with merge-early slices and named mutations.
- **Caveats:**
  - G-S1 must be measured before GLA timing scenarios are written;
  - disguise crosses vision, targeting and the AI, and is C's first slice for that reason;
  - phase 0 step 0 must confirm M3b and projectile collision landed;
  - unverified details are named where used: whether a masked hole is drawn, where EA sets the weapon-set crate model condition, Cash Bounty on structures, holes in the AI build list, `ignoreDockingBones` for workers, and the GLA tick budget.
