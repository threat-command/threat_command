# Zero Hour roster — build inventory

Every structure, unit, upgrade, special power and general promotion a player can build or unlock in stock *Command & Conquer Generals: Zero Hour* (patch 1.04). It is the checklist for a new skin: each row is something the new skin needs an equivalent for.

**Source.** Generated from solar.io's own install, `INIZH.big.stock.bak` (the unmodded INI) and `EnglishZH.big` → `generals.csf` for display names. Each side's roster comes from walking its build tree: starting Command Center and Dozer/Worker → every build button → every building or unit that can be built → their buttons, plus the promotion menus. So a unit is listed only if a player can actually get it in skirmish. Names, costs and ids only; no game files are in the repo. The companion [`zero-hour-roster.csv`](zero-hour-roster.csv) has one row per item with blank `new_name`, `status` and `notes` columns for tracking.

## How the factions are structured

Zero Hour has **3 base factions** (USA, China, GLA) and **9 sub-faction generals**, three per base faction. Each general is a full copy of its base faction with a handful of swaps: a few units replaced, added or removed, different upgrades, and a different promotion tree. So for a new skin the real work is the three base rosters, plus a short delta list per general.

| Faction | Structures | Infantry | Vehicles | Aircraft | Upgrades | Special powers | Promotion picks |
|---|---|---|---|---|---|---|---|
| USA | 11 | 5 | 9 | 5 | 18 | 16 | 17 |
| China | 12 | 4 | 11 | 2 | 21 | 14 | 18 |
| GLA | 15 | 8 | 11 | 0 | 24 | 10 | 15 |

That is **93 buildable structures and units across the three base factions**. The generals add roughly 2–8 new structures/units each (listed below), and there is a set of supporting objects that are never built directly but still need art: drones, power aircraft, walls, GLA holes, Overlord add-ons.

Counts include the Dozer/Worker and the Command Center. "Special powers" are the activated abilities on the command bar (airstrikes, superweapons, scans). "Promotion picks" are the general's-points purchases at ranks 1, 3 and 8; many are three levels of the same power.

## Contents

- [USA](#usa) and its generals
- [China](#china) and its generals
- [GLA](#gla) and its generals
- [Boss General](#boss-general)
- [Supporting objects](#supporting-objects-not-built-directly)
- [Neutral and map objects](#neutral-and-map-objects)

## USA

### Structures

| Name | Cost | Needs promotion | ZH id |
|---|---|---|---|
| **Cold Fusion Reactor** | $800 |  | `AmericaPowerPlant` |
| **Strategy Center** | $2,500 |  | `AmericaStrategyCenter` |
| **Barracks** | $600 |  | `AmericaBarracks` |
| **Supply Drop Zone** | $2,500 |  | `AmericaSupplyDropZone` |
| **Supply Center** | $2,000 |  | `AmericaSupplyCenter` |
| **Particle Cannon** | $5,000 |  | `AmericaParticleCannonUplink` |
| **Patriot Missile System** | $1,000 |  | `AmericaPatriotBattery` |
| **Command Center** | $2,000 |  | `AmericaCommandCenter` |
| **Fire Base** | $1,000 |  | `AmericaFireBase` |
| **War Factory** | $2,000 |  | `AmericaWarFactory` |
| **Air Field** | $1,000 |  | `AmericaAirfield` |

### Infantry

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **Ranger** | $225 | Barracks |  | `AmericaInfantryRanger` |
| **Missile Defender** | $300 | Barracks |  | `AmericaInfantryMissileDefender` |
| **Colonel Burton** | $1,500 | Barracks |  | `AmericaInfantryColonelBurton` |
| **Pathfinder** | $600 | Barracks | Pathfinder | `AmericaInfantryPathfinder` |
| **Bio-Hazard Technician** | $200 | Barracks |  | `AmericaInfantryBiohazardTech` |

### Vehicles

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **Construction Dozer** | $1,000 | Command Center |  | `AmericaVehicleDozer` |
| **Crusader** | $900 | War Factory |  | `AmericaTankCrusader` |
| **Tomahawk** | $1,200 | War Factory |  | `AmericaVehicleTomahawk` |
| **Humvee** | $700 | War Factory |  | `AmericaVehicleHumvee` |
| **Ambulance** | $600 | War Factory |  | `AmericaVehicleMedic` |
| **Paladin** | $1,100 | War Factory | Paladin Tank | `AmericaTankPaladin` |
| **Sentry Drone** | $800 | War Factory |  | `AmericaVehicleSentryDrone` |
| **Avenger** | $2,000 | War Factory |  | `AmericaTankAvenger` |
| **Microwave Tank** | $800 | War Factory |  | `AmericaTankMicrowave` |

### Aircraft

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **Chinook** | $1,200 | Supply Center |  | `AmericaVehicleChinook` |
| **Raptor** | $1,400 | Air Field |  | `AmericaJetRaptor` |
| **Comanche** | $1,500 | Air Field |  | `AmericaVehicleComanche` |
| **Aurora Bomber** | $2,500 | Air Field |  | `AmericaJetAurora` |
| **Stealth Fighter** | $1,600 | Air Field | Stealth Fighter | `AmericaJetStealthFighter` |

### Upgrades

Scope `player` = researched once, applies to every unit; `object` = bought per building or per unit.

| Name | Cost | Researched at | Scope | ZH id |
|---|---|---|---|---|
| **Control Rods** | $500 | Cold Fusion Reactor | object | `Upgrade_AmericaAdvancedControlRods` |
| **Chemical Suits** | $1,000 | Strategy Center | player | `Upgrade_AmericaChemicalSuits` |
| **MOAB: Mother Of All Bombs** | $4,000 | Strategy Center | player | `Upgrade_AmericaMOAB` |
| **Composite Armor** | $2,000 | Strategy Center | player | `Upgrade_AmericaCompositeArmor` |
| **Advanced Training** | $1,500 | Strategy Center | player | `Upgrade_AmericaAdvancedTraining` |
| **Drone Armor** | $500 | Strategy Center | player | `Upgrade_AmericaDroneArmor` |
| **Supply Lines** | $800 | Strategy Center | player | `Upgrade_AmericaSupplyLines` |
| **Ranger Flash-Bang Grenades** | $800 | Barracks | player | `Upgrade_AmericaRangerFlashBangGrenade` |
| **Capture Building** | $1,000 | Barracks | player | `Upgrade_InfantryCaptureBuilding` |
| **Sentry Drone Gun** | $1,000 | War Factory | player | `Upgrade_AmericaSentryDroneGun` |
| **TOW Missile** | $800 | War Factory | player | `Upgrade_AmericaTOWMissile` |
| **Comanche Rocket Pods** | $800 | Air Field | player | `Upgrade_ComancheRocketPods` |
| **America Laser Missiles** | $1,500 | Air Field | player | `Upgrade_AmericaLaserMissiles` |
| **Countermeasures** | $1,000 | Air Field | player | `Upgrade_AmericaCountermeasures` |
| **Bunker Buster Missiles** | $1,500 | Air Field | player | `Upgrade_AmericaBunkerBusters` |
| **Battle Drone** | $300 | Avenger, Crusader, Microwave Tank, Paladin, Humvee, Ambulance, Tomahawk | object | `Upgrade_AmericaBattleDrone` |
| **Scout Drone** | $100 | Avenger, Crusader, Microwave Tank, Paladin, Humvee, Ambulance, Tomahawk | object | `Upgrade_AmericaScoutDrone` |
| **Hellfire Drone** | $500 | Avenger, Crusader, Microwave Tank, Paladin, Humvee, Ambulance, Tomahawk | object | `Upgrade_AmericaHellfireDrone` |

### Special powers

- **Spy Drone** — Command Center
- **Paradrop** — Command Center
- **A10 Missile Strike** — Command Center
- **Emergency Repair** — Command Center
- **Fuel Air Bomb** — Command Center
- **Particle Cannon** — Particle Cannon
- **Spy Satellite** — Command Center
- **Intelligence** — Strategy Center
- **Spectre Gunship** — Command Center
- **Leaflet Drop** — Command Center
- **Bombardment Battle Plan** — Strategy Center
- **Capture Building** — Ranger
- **Laser Missile Attack** — Missile Defender
- **Timed Demo Charge** — Colonel Burton
- **Remote Demo Charge** — Colonel Burton
- **Clean Toxins** — Bio-Hazard Technician, Ambulance

### General promotions

- **Rank 1:** Paladin Tank, Stealth Fighter, Spy Drone
- **Rank 3:** Pathfinder, Para Drop (levels 1–3), A10 Strike (levels 1–3), Emergency Repair (levels 1–3)
- **Rank 8:** Fuel Air Bomb, Leaflet Drop, Spectre Gunship, Mother Of All Bombs

### Superweapon General (Alexander)

Same roster as base USA except:

- **Structures:** adds **EMP Patriot System** ($900); drops Patriot Missile System
- **Infantry:** drops Bio-Hazard Technician
- **Vehicles:** drops Crusader, Paladin
- **Aircraft:** adds **Aurora Alpha Bomber** ($2,000); drops Aurora Bomber
- **Upgrades:** drops Composite Armor
- **Promotions:** drops Paladin Tank

### Laser General (Townes)

Same roster as base USA except:

- **Structures:** adds **Laser Defense Turret** ($1,000); drops Patriot Missile System
- **Infantry:** drops Bio-Hazard Technician
- **Vehicles:** adds **Laser Tank** ($900); drops Crusader, Tomahawk, Paladin
- **Promotions:** drops Paladin Tank

### Air Force General (Granger)

Same roster as base USA except:

- **Infantry:** drops Bio-Hazard Technician
- **Vehicles:** drops Crusader, Paladin
- **Aircraft:** adds **Combat Chinook** ($1,200), **King Raptor** ($1,100); drops Raptor
- **Upgrades:** adds **Stealth Comanche** ($1,500); drops Composite Armor
- **Special powers:** adds **Carpet Bomb**
- **Promotions:** adds Carpet Bomb; drops Paladin Tank, Stealth Fighter

## China

### Structures

| Name | Cost | Needs promotion | ZH id |
|---|---|---|---|
| **Nuclear Reactor** | $1,000 |  | `ChinaPowerPlant` |
| **Internet Center** | $2,500 |  | `ChinaInternetCenter` |
| **Barracks** | $500 |  | `ChinaBarracks` |
| **Air Field** | $1,000 |  | `ChinaAirfield` |
| **Supply Center** | $1,500 |  | `ChinaSupplyCenter` |
| **Propaganda Center** | $2,000 |  | `ChinaPropagandaCenter` |
| **Bunker** | $400 |  | `ChinaBunker` |
| **Speaker Tower** | $500 |  | `ChinaSpeakerTower` |
| **Gattling Cannon** | $1,200 |  | `ChinaGattlingCannon` |
| **Nuclear Missile** | $5,000 |  | `ChinaNuclearMissileLauncher` |
| **War Factory** | $2,000 |  | `ChinaWarFactory` |
| **Command Center** | $2,000 |  | `ChinaCommandCenter` |

### Infantry

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **Red Guard** | $300 | Barracks |  | `ChinaInfantryRedguard` |
| **Tank Hunter** | $300 | Barracks |  | `ChinaInfantryTankHunter` |
| **Hacker** | $625 | Barracks |  | `ChinaInfantryHacker` |
| **Black Lotus** | $1,500 | Barracks |  | `ChinaInfantryBlackLotus` |

### Vehicles

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **Construction Dozer** | $1,000 | Command Center |  | `ChinaVehicleDozer` |
| **Supply Truck** | $600 | Supply Center |  | `ChinaVehicleSupplyTruck` |
| **Battlemaster** | $800 | War Factory |  | `ChinaTankBattleMaster` |
| **Overlord** | $2,000 | War Factory |  | `ChinaTankOverlord` |
| **Troop Crawler** | $1,400 | War Factory |  | `ChinaVehicleTroopCrawler` |
| **Listening Outpost** | $800 | War Factory |  | `ChinaVehicleListeningOutpost` |
| **Gattling Tank** | $800 | War Factory |  | `ChinaTankGattling` |
| **Dragon Tank** | $800 | War Factory |  | `ChinaTankDragon` |
| **Inferno Cannon** | $900 | War Factory |  | `ChinaVehicleInfernoCannon` |
| **Nuke Cannon** | $1,600 | War Factory | Nuke Cannon | `ChinaVehicleNukeLauncher` |
| **ECM Tank** | $800 | War Factory |  | `ChinaTankECM` |

### Aircraft

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **MiG** | $1,200 | Air Field |  | `ChinaJetMIG` |
| **Helix** | $1,500 | Air Field |  | `ChinaVehicleHelix` |

### Upgrades

Scope `player` = researched once, applies to every unit; `object` = bought per building or per unit.

| Name | Cost | Researched at | Scope | ZH id |
|---|---|---|---|---|
| **Radar** | $500 | Command Center | object | `Upgrade_ChinaRadar` |
| **Land Mines** | $600 | Air Field, Barracks, Bunker, Command Center, Gattling Cannon, Internet Center, Nuclear Missile, Nuclear Reactor, Propaganda Center, Supply Center, War Factory | object | `Upgrade_ChinaMines` |
| **Neutron Mines** | $500 | Air Field, Barracks, Bunker, Command Center, Gattling Cannon, Internet Center, Nuclear Missile, Nuclear Reactor, Propaganda Center, Supply Center, War Factory | object | `Upgrade_ChinaEMPMines` |
| **Satellite Hack I** | $1,000 | Internet Center | player | `Upgrade_ChinaSatelliteHackOne` |
| **Satellite Hack II** | $2,500 | Internet Center | player | `Upgrade_ChinaSatelliteHackTwo` |
| **Capture Building** | $1,000 | Barracks | player | `Upgrade_InfantryCaptureBuilding` |
| **Aircraft Armor** | $1,000 | Air Field | player | `Upgrade_ChinaAircraftArmor` |
| **Nationalism** | $2,000 | Propaganda Center | player | `Upgrade_Nationalism` |
| **Subliminal Messaging** | $500 | Propaganda Center | player | `Upgrade_ChinaSubliminalMessaging` |
| **Uranium Shells** | $2,500 | Nuclear Missile | player | `Upgrade_ChinaUraniumShells` |
| **Nuclear Tanks** | $2,000 | Nuclear Missile | player | `Upgrade_ChinaNuclearTanks` |
| **Neutron Shells** | $2,500 | Nuclear Missile | player | `Upgrade_ChinaNeutronShells` |
| **Chain Guns** | $1,500 | War Factory | player | `Upgrade_ChinaChainGuns` |
| **Black Napalm** | $2,000 | War Factory | player | `Upgrade_ChinaBlackNapalm` |
| **Helix Battle Bunker** | $400 | Helix | object | `Upgrade_ChinaHelixBattleBunker` |
| **Helix Propaganda Tower** | $500 | Helix | object | `Upgrade_ChinaHelixPropagandaTower` |
| **Helix Gattling Cannon** | $1,200 | Helix | object | `Upgrade_ChinaHelixGattlingCannon` |
| **Napalm Bomb** | $800 | Helix | object | `Upgrade_HelixNapalmBomb` |
| **Overlord Battle Bunker** | $400 | Overlord | object | `Upgrade_ChinaOverlordBattleBunker` |
| **Overlord Gattling Cannon** | $1,200 | Overlord | object | `Upgrade_ChinaOverlordGattlingCannon` |
| **Overlord Propaganda Tower** | $500 | Overlord | object | `Upgrade_ChinaOverlordPropagandaTower` |

### Special powers

- **Cluster Mines** — Command Center
- **Artillery Barrage** — Command Center
- **Cash Hack** — Command Center
- **Emergency Repair** — Command Center
- **EMP Pulse** — Command Center
- **Nuclear Missile** — Nuclear Missile
- **Carpet Bomb** — Command Center
- **Frenzy** — Command Center
- **Napalm Strike** — Command Center
- **Capture Building** — Red Guard
- **TNT Attack** — Tank Hunter
- **Disable Building** — Hacker
- **Vehicle Hack** — Black Lotus
- **Drop a Napalm Bomb** — Helix

### General promotions

- **Rank 1:** Red Guard Training, Artillery Training, Nuke Cannon
- **Rank 3:** Cluster Mines, Carpet Bomb, Artillery Barrage (levels 1–3), Cash Hack (levels 1–3), Emergency Repair (levels 1–3), Frenzy (levels 1–3)
- **Rank 8:** EMP Pulse

### Tank General (Kwai)

Same roster as base China except:

- **Vehicles:** adds **Emperor** ($1,900); drops Overlord, Inferno Cannon, Nuke Cannon
- **Upgrades:** adds **Auto Loader** ($2,500); drops Neutron Shells, Overlord Battle Bunker, Overlord Propaganda Tower
- **Special powers:** adds **Tank Drop**; drops Napalm Strike
- **Promotions:** adds Battlemaster Training, Tank Drop (levels 1–3); drops Artillery Training, Nuke Cannon, Cash Hack (levels 1–3)

### Infantry General (Fai)

Same roster as base China except:

- **Structures:** adds **Fortified Bunker** ($700); drops Bunker
- **Infantry:** adds **Mini-Gunner** ($350); drops Red Guard
- **Vehicles:** adds **Assault Troop Transport** ($2,400), **Attack Outpost** ($1,000); drops Battlemaster, Overlord, Troop Crawler, Listening Outpost, Gattling Tank
- **Aircraft:** adds **Assault Helix** ($1,500); drops Helix
- **Upgrades:** adds **Patriotism** ($2,000); drops Nationalism, Uranium Shells, Nuclear Tanks, Helix Propaganda Tower, Helix Gattling Cannon, Overlord Battle Bunker, Overlord Gattling Cannon, Overlord Propaganda Tower
- **Special powers:** adds **Paradrop**
- **Promotions:** adds Mini-Gunner Training, Infantry Paradrop (levels 1–3); drops Red Guard Training, Cash Hack (levels 1–3)

### Nuke General (Tao)

Same roster as base China except:

- **Structures:** adds **Advanced Nuclear Reactor** ($1,200); drops Nuclear Reactor
- **Upgrades:** adds **Isotope Stability** ($2,000), **Tactical Nuke MiG** ($2,000), **Nuke Bomb** ($800); drops Uranium Shells, Nuclear Tanks, Napalm Bomb
- **Special powers:** adds **Nuke Bomber**, **Drop a Nuke Bomb**; drops Carpet Bomb, Drop a Napalm Bomb
- **Promotions:** adds Nuke Bomber; drops Nuke Cannon, Carpet Bomb

## GLA

### Structures

| Name | Cost | Needs promotion | ZH id |
|---|---|---|---|
| **Supply Stash** | $1,500 |  | `GLASupplyStash` |
| **Demo Trap** | $400 |  | `GLADemoTrap` |
| **Barracks** | $500 |  | `GLABarracks` |
| **Palace** | $2,500 |  | `GLAPalace` |
| **Stinger Site** | $900 |  | `GLAStingerSite` |
| **Black Market** | $2,500 |  | `GLABlackMarket` |
| **Tunnel Network** | $800 |  | `GLATunnelNetwork` |
| **SCUD Storm** | $5,000 |  | `GLAScudStorm` |
| **Arms Dealer** | $2,500 |  | `GLAArmsDealer` |
| **Command Center** | $2,000 |  | `GLACommandCenter` |
| **Command Center (decoy)** | $500 |  | `FakeGLACommandCenter` |
| **Barracks (decoy)** | $125 |  | `FakeGLABarracks` |
| **Supply Stash (decoy)** | $375 |  | `FakeGLASupplyStash` |
| **Arms Dealer (decoy)** | $625 |  | `FakeGLAArmsDealer` |
| **Black Market (decoy)** | $625 |  | `FakeGLABlackMarket` |

### Infantry

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **Worker** | $200 | Command Center, Supply Stash |  | `GLAInfantryWorker` |
| **Rebel** | $150 | Barracks |  | `GLAInfantryRebel` |
| **RPG Trooper** | $300 | Barracks |  | `GLAInfantryTunnelDefender` |
| **Terrorist** | $200 | Barracks |  | `GLAInfantryTerrorist` |
| **Angry Mob** | $800 | Barracks |  | `GLAInfantryAngryMobNexus` |
| **Hijacker** | $400 | Barracks | Hijacker | `GLAInfantryHijacker` |
| **Jarmen Kell** | $1,500 | Barracks |  | `GLAInfantryJarmenKell` |
| **Saboteur** | $800 | Barracks |  | `GLAInfantrySaboteur` |

### Vehicles

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **Scorpion** | $600 | Arms Dealer |  | `GLATankScorpion` |
| **Technical** | $500 | Arms Dealer |  | `GLAVehicleTechnical` |
| **Radar Van** | $500 | Arms Dealer |  | `GLAVehicleRadarVan` |
| **Quad Cannon** | $700 | Arms Dealer |  | `GLAVehicleQuadCannon` |
| **Toxin Tractor** | $600 | Arms Dealer |  | `GLAVehicleToxinTruck` |
| **Rocket Buggy** | $900 | Arms Dealer |  | `GLAVehicleRocketBuggy` |
| **Marauder Tank** | $800 | Arms Dealer | Marauder Tank | `GLATankMarauder` |
| **Bomb Truck** | $1,200 | Arms Dealer |  | `GLAVehicleBombTruck` |
| **SCUD Launcher** | $1,200 | Arms Dealer | SCUD Launcher | `GLAVehicleScudLauncher` |
| **Combat Cycle** | $500 | Arms Dealer |  | `GLAVehicleCombatBike` |
| **Battle Bus** | $1,000 | Arms Dealer |  | `GLAVehicleBattleBus` |

### Upgrades

Scope `player` = researched once, applies to every unit; `object` = bought per building or per unit.

| Name | Cost | Researched at | Scope | ZH id |
|---|---|---|---|---|
| **Switch to Fake Structures** | $0 | Worker | object | `Upgrade_GLAWorkerFakeCommandSet` |
| **Switch to Real Structures** | $0 | Worker | object | `Upgrade_GLAWorkerRealCommandSet` |
| **Booby Trap** | $1,000 | Barracks | player | `Upgrade_GLAInfantryRebelBoobyTrapAttack` |
| **Capture Building** | $1,000 | Barracks | player | `Upgrade_InfantryCaptureBuilding` |
| **Fortified Structure** | $1,000 | Palace | player | `Upgrade_GLAFortifiedStructure` |
| **Arm The Mob** | $1,000 | Palace | player | `Upgrade_GLAArmTheMob` |
| **Camouflage** | $2,000 | Palace | player | `Upgrade_GLACamouflage` |
| **Toxin Shells** | $1,000 | Palace | player | `Upgrade_GLAToxinShells` |
| **Anthrax Beta** | $2,500 | Palace | player | `Upgrade_GLAAnthraxBeta` |
| **Camo Netting** | $500 | Stinger Site, Tunnel Network | object | `Upgrade_GLACamoNetting` |
| **AP Bullets** | $2,000 | Black Market | player | `Upgrade_GLAAPBullets` |
| **Armor Piercing Rockets** | $2,000 | Black Market | player | `Upgrade_GLAAPRockets` |
| **Junk Repair** | $2,000 | Black Market | player | `Upgrade_GLAJunkRepair` |
| **Rocket Buggy Ammo** | $1,200 | Black Market | player | `Upgrade_GLABuggyAmmo` |
| **Radar Van Scan** | $500 | Black Market | player | `Upgrade_GLARadarVanScan` |
| **Worker Shoes** | $1,000 | Black Market | player | `Upgrade_GLAWorkerShoes` |
| **Scorpion Rocket** | $1,000 | Arms Dealer | player | `Upgrade_GLAScorpionRocket` |
| **Real Command Center** | $1,500 | Command Center | object | `Upgrade_BecomeRealGLACommandCenter` |
| **Real Barracks** | $375 | Barracks | object | `Upgrade_BecomeRealGLABarracks` |
| **Real Supply Stash** | $1,125 | Supply Stash | object | `Upgrade_BecomeRealGLASupplyStash` |
| **Real Arms Dealer** | $1,875 | Arms Dealer | object | `Upgrade_BecomeRealGLAArmsDealer` |
| **Real Black Market** | $1,875 | Black Market | object | `Upgrade_BecomeRealGLABlackMarket` |
| **Bio-Bomb** | $500 | Bomb Truck | object | `Upgrade_GLABombTruckBioBomb` |
| **High-Explosive Bomb** | $500 | Bomb Truck | object | `Upgrade_GLABombTruckHighExplosiveBomb` |

### Special powers

- **Ambush** — Command Center
- **Emergency Repair** — Command Center
- **Anthrax Bomb** — Command Center
- **SCUD Storm** — SCUD Storm
- **Radar Scan** — Radar Van
- **Sneak Attack** — Command Center
- **GPS Scrambler** — Command Center
- **Capture Building** — Rebel
- **Booby Trap Attack** — Rebel
- **Disguise as Vehicle** — Bomb Truck

### General promotions

- **Rank 1:** SCUD Launcher, Marauder Tank, Technical Training
- **Rank 3:** Hijacker, Rebel Ambush (levels 1–2), Cash Bounty (levels 1–3), Emergency Repair (levels 1–3)
- **Rank 8:** Anthrax Bomb, Sneak Attack, GPS Scrambler

### Toxin General (Thrax)

Same roster as base GLA except:

- **Structures:** adds **Toxin Network** ($800); drops Tunnel Network
- **Infantry:** adds **Toxin Rebel** ($200), **Toxin Terrorist** ($200); drops Rebel, Terrorist, Hijacker, Saboteur
- **Upgrades:** adds **Anthrax Gamma** ($1,500); drops Booby Trap, Camouflage, Toxin Shells, Anthrax Beta, Camo Netting, High-Explosive Bomb
- **Special powers:** drops GPS Scrambler, Booby Trap Attack
- **Promotions:** drops Hijacker, GPS Scrambler

### Demolition General (Juhziz)

Same roster as base GLA except:

- **Structures:** adds **Advanced Demo Trap** ($200); drops Demo Trap
- **Infantry:** drops Hijacker, Saboteur
- **Upgrades:** adds **Demolitions** ($2,000); drops Booby Trap, Camouflage, Toxin Shells, Anthrax Beta, Camo Netting, Bio-Bomb
- **Special powers:** adds **Timed Demo Charge**, **Remote Demo Charge**
- **Promotions:** drops Hijacker, GPS Scrambler

### Stealth General (Kassad)

Same roster as base GLA except:

- **Vehicles:** drops Scorpion, Marauder Tank, SCUD Launcher
- **Upgrades:** drops Booby Trap, Camouflage, Toxin Shells, Scorpion Rocket
- **Special powers:** drops Booby Trap Attack
- **Promotions:** drops SCUD Launcher, Marauder Tank, Hijacker

## Boss General

Boss General (Leang) — Generals Challenge final opponent. The INI marks it playable, but stock skirmish menus do not offer it. It mixes units from all three base factions. Listed for completeness — skip it unless the new skin wants a boss faction.

### Structures

| Name | Cost | Needs promotion | ZH id |
|---|---|---|---|
| **Cold Fusion Reactor** | $800 |  | `Boss_PowerPlant` |
| **Bunker** | $400 |  | `Boss_Bunker` |
| **Supply Center** | $1,500 |  | `Boss_SupplyCenter` |
| **Gattling Cannon** | $1,200 |  | `Boss_GattlingCannon` |
| **Barracks** | $500 |  | `Boss_Barracks` |
| **Patriot Missile System** | $1,000 |  | `Boss_PatriotBattery` |
| **War Factory** | $2,000 |  | `Boss_WarFactory` |
| **Tunnel Network** | $800 |  | `Boss_TunnelNetwork` |
| **Air Field** | $1,000 |  | `Boss_Airfield` |
| **Speaker Tower** | $500 |  | `Boss_SpeakerTower` |
| **Nuclear Missile** | $5,000 |  | `Boss_NuclearMissileLauncher` |
| **Command Center** | $2,000 |  | `Boss_CommandCenter` |
| **SCUD Storm** | $5,000 |  | `Boss_ScudStorm` |
| **Particle Cannon** | $5,000 |  | `Boss_ParticleCannonUplink` |

### Units

| Name | Cost | Built at | Needs promotion | ZH id |
|---|---|---|---|---|
| **Ranger** | $225 | Barracks |  | `Boss_InfantryRanger` |
| **Black Lotus** | $1,500 | Barracks |  | `Boss_InfantryBlackLotus` |
| **Tank Hunter** | $300 | Barracks |  | `Boss_InfantryTankHunter` |
| **Jarmen Kell** | $1,500 | Barracks |  | `Boss_InfantryJarmenKell` |
| **Hacker** | $625 | Barracks |  | `Boss_InfantryHacker` |
| **Colonel Burton** | $1,500 | Barracks |  | `Boss_InfantryColonelBurton` |
| **Pathfinder** | $600 | Barracks | Pathfinder | `Boss_InfantryPathfinder` |
| **Angry Mob** | $800 | Barracks |  | `Boss_InfantryAngryMobNexus` |
| **Construction Dozer** | $1,000 | Command Center |  | `Boss_VehicleDozer` |
| **Supply Truck** | $600 | Supply Center |  | `Boss_VehicleSupplyTruck` |
| **Paladin** | $1,100 | War Factory | Paladin Tank | `Boss_TankPaladin` |
| **Gattling Tank** | $800 | War Factory |  | `Boss_TankGattling` |
| **Dragon Tank** | $800 | War Factory |  | `Boss_TankDragon` |
| **Avenger** | $2,000 | War Factory |  | `Boss_TankAvenger` |
| **Overlord** | $2,000 | War Factory |  | `Boss_TankOverlord` |
| **Tomahawk** | $1,200 | War Factory |  | `Boss_VehicleTomahawk` |
| **Combat Cycle** | $500 | War Factory |  | `Boss_VehicleCombatBikeTerrorist` |
| **Rocket Buggy** | $900 | War Factory |  | `Boss_VehicleRocketBuggy` |
| **Sentry Drone** | $800 | War Factory |  | `Boss_VehicleSentryDrone` |
| **MiG** | $1,200 | Air Field |  | `Boss_JetMIG` |
| **King Raptor** | $1,100 | Air Field |  | `Boss_JetRaptor` |
| **Helix** | $1,200 | Air Field |  | `Boss_VehicleHelix` |
| **Aurora Bomber** | $2,500 | Air Field |  | `Boss_JetAurora` |

## Supporting objects (not built directly)

These are spawned by upgrades, powers or other units rather than built from a button, so they are not in the tables above. They still need models and art. Base-faction versions only; each general has its own copies of the ones it uses.

- **USA drones:** Battle Drone, Scout Drone and Hellfire Drone (per-vehicle drone upgrades), Repair Drone, Spy Drone (power)
- **USA power aircraft:** A10 Thunderbolt (A10 strike), B52 and B3 bombers (Fuel Air Bomb, MOAB), Cargo Plane (Paradrop, Supply Drop Zone), Spectre Gunship
- **USA other:** Pilot (ejects from destroyed vehicles), Security Fence and Wall
- **China:** Cargo Plane (paradrop, carpet bomb), Overlord add-ons (Gattling Cannon, Propaganda Tower, Battle Bunker — Helix gets the same three), Concrete Wall
- **GLA:** GLA Hole (left behind when any GLA building dies; rebuilds it unless destroyed — one per building), Angry Mob members (Rebel Ambush / Angry Mob power), Cargo Plane, Tank Trap, Burning Barricade, Technical chassis variants (3 random looks), Combat Cycle rider variants, Sneak Attack tunnel
- **Hulks and debris:** destroyed-vehicle hulks and building rubble for nearly every unit (`Hulk.ini`, per-unit debris objects)
- **Projectiles and weapon objects:** missiles, shells, bombs, toxin puddles, mines, Particle Cannon beam, Nuke and Scud Storm warheads (`WeaponObjects.ini`, ~100 objects)

## Neutral and map objects

Not faction content, so a faction skin does not need them, but a full game reskin would.

- **Capturable tech buildings:** Oil Derrick, Oil Refinery, Hospital, Artillery Platform, Reinforcement Pad, Repair Pad, Repair Bay
- **Supply sources:** Supply Dock, Supply Pile, Small Supply Pile, Supply Warehouse
- **Map content (counts of object definitions):** 310 civilian buildings, 228 civilian props, 308 civilian units (cars, trucks, people, animals), 60 nature props (trees, rocks), 2 nature units

## Notes and limits

- Costs are the stock 1.04 values. Promotions cost general's points, not money.
- "Needs promotion" means the unit is in the build menu but locked until that promotion is bought (Paladin, Stealth Fighter, Pathfinder and so on).
- General deltas are matched by display name, so a unit renamed by a general (Laser Crusader, Laser Defense Turret) shows as one drop plus one add. A few general units keep the base name but change the model or weapon (for example the Superweapon General's cheaper structures, the Stealth General's camouflaged Technical); check the INI when skinning those.
- Campaign-only and cinematic objects (`*CINEUnit.ini`, `GC_*` challenge files) are excluded.
